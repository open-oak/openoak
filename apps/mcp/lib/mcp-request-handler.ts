import {
  type AuthInfo,
  bearerAuthChallengeResponse,
  classifyInboundRequest,
  createMcpHandler,
  INVALID_REQUEST,
  isJsonContentType,
  isJSONRPCRequest,
  type JSONRPCRequest,
  McpServer,
  OAuthError,
  OAuthErrorCode,
  PARSE_ERROR,
  readRequestBody,
  UnsupportedProtocolVersionError,
  verifyBearerToken,
} from "@modelcontextprotocol/server";
import { mcpAuthConfig, verifyOpenOakToken } from "@/lib/auth";
import { getOpenOakToolScope, registerOpenOakTools } from "@/lib/register-tools";
import {
  applyMcpCors,
  forbiddenMcpRequest,
  validateMcpRequestTarget,
} from "@/lib/http-security";
import { checkMcpRateLimit } from "@/lib/rate-limit";

const MODERN_PROTOCOL_VERSION = "2026-07-28";

const transport = createMcpHandler(() => {
  const server = new McpServer({ name: "openoak", version: "0.1.0" }, {
    instructions: [
      "OpenOak provides authenticated access to Outline notes, Kanban projects, and Todo tasks.",
      "Read the latest updatedAt or revision before mutating an existing record.",
      "Never retry a conflict by overwriting newer data; read again and reconcile first.",
      "Todo task and Outline note deletion move items to Trash.",
      "Check the tool description for the effect of a destructive action and get confirmation before proceeding.",
    ].join(" "),
    capabilities: { tools: { listChanged: false } },
    cacheHints: {
      "server/discover": { ttlMs: 300_000, cacheScope: "public" },
      "tools/list": { ttlMs: 300_000, cacheScope: "public" },
    },
  });
  registerOpenOakTools(server);
  return server;
}, { legacy: "stateless" });

const resourceMetadataUrl = `${mcpAuthConfig.resource}/.well-known/oauth-protected-resource`;

function rpcError(status: number, code: number, message: string, id: string | number | null = null, data?: unknown) {
  return Response.json({
    jsonrpc: "2.0",
    id,
    error: { code, message, ...(data === undefined ? {} : { data }) },
  }, { status });
}

function nameHeaderMatches(header: string | undefined, name: string) {
  if (!header || /[^\x20-\x7e]/.test(header)) return false;
  if (header.startsWith("=?base64?") && header.endsWith("?=")) {
    return header === `=?base64?${Buffer.from(name).toString("base64")}?=`;
  }
  return header === name;
}

type ParsedMcpPost = { body: unknown; message?: JSONRPCRequest };

async function parseMcpPost(request: Request): Promise<ParsedMcpPost | Response> {
  if (!isJsonContentType(request.headers.get("content-type"))) {
    return rpcError(415, -32000, "Unsupported Media Type: Content-Type must be application/json");
  }
  let body: unknown;
  try {
    const read = await readRequestBody(request);
    if (read.tooLarge) return rpcError(413, -32000, "MCP request body exceeds 4 MiB.");
    body = JSON.parse(read.text);
  } catch {
    return rpcError(400, PARSE_ERROR, "Parse error: expected a JSON-RPC message.");
  }
  if (Array.isArray(body)) {
    return rpcError(400, INVALID_REQUEST, "Invalid Request: JSON-RPC batches are not supported.");
  }

  const protocolVersionHeader = request.headers.get("mcp-protocol-version") ?? undefined;
  const mcpMethodHeader = request.headers.get("mcp-method") ?? undefined;
  const mcpNameHeader = request.headers.get("mcp-name") ?? undefined;
  const route = classifyInboundRequest({ httpMethod: request.method, protocolVersionHeader, mcpMethodHeader, mcpNameHeader, body });
  const message = isJSONRPCRequest(body) ? body : undefined;
  const id = message?.id ?? null;

  if (route.kind === "reject") {
    return rpcError(route.httpStatus, route.code, route.message, id, route.data);
  }
  if (route.kind === "modern") {
    if (route.classification.revision !== MODERN_PROTOCOL_VERSION) {
      const error = new UnsupportedProtocolVersionError({
        requested: route.classification.revision ?? "unknown",
        supported: [MODERN_PROTOCOL_VERSION],
      });
      return rpcError(400, error.code, error.message, id, error.data);
    }
    if (message) {
      // The SDK classifier checks version and method agreement. Its HTTP
      // transport checks required headers and names again before dispatch.
      if (!protocolVersionHeader || !mcpMethodHeader || /[^\x20-\x7e]/.test(mcpMethodHeader)) {
        return rpcError(400, -32020, "Missing or malformed MCP-Protocol-Version or Mcp-Method header.", id);
      }
      const { method, params } = message;
      if (method === "resources/read" || method === "tools/call" || method === "prompts/get") {
        const name = method === "resources/read" ? params?.uri : params?.name;
        if (typeof name !== "string" || !nameHeaderMatches(mcpNameHeader, name)) {
          return rpcError(400, -32020, "Mcp-Name must match the request body.", id);
        }
      }
    }
  }
  return { body, message };
}

async function scopeAwareTransport(request: Request, auth: AuthInfo, parsed?: ParsedMcpPost) {
  const message = parsed?.message;
  const toolName = message?.method === "tools/call" && typeof message.params?.name === "string"
    ? message.params.name : undefined;
  const toolScope = toolName ? getOpenOakToolScope(toolName, message?.params?.arguments) : undefined;
  if (toolScope && !auth.scopes.includes(toolScope)) {
    return bearerAuthChallengeResponse(
      new OAuthError(OAuthErrorCode.InsufficientScope, `This tool requires ${toolScope}.`),
      { requiredScopes: [toolScope], resourceMetadataUrl },
    );
  }
  if (parsed) {
    request.auth = auth;
    const rateLimit = checkMcpRateLimit(request, toolScope ?? "openoak:read");
    if (rateLimit.exceeded) {
      console.info(JSON.stringify({
        requestId: typeof auth.extra?.requestId === "string" ? auth.extra.requestId : crypto.randomUUID(),
        toolName: toolName || message?.method || "unknown",
        durationMs: 0,
        outcome: rateLimit.allowed ? "rate_limit_observed" : "rate_limited",
        errorClass: "rate_limit",
      }));
    }
    if (!rateLimit.allowed) {
      return new Response("Too many requests. Try again shortly.", {
        status: 429,
        headers: {
          "Cache-Control": "no-store",
          "RateLimit-Limit": String(rateLimit.limit),
          "RateLimit-Remaining": String(rateLimit.remaining),
          "Retry-After": String(rateLimit.retryAfterSeconds),
        },
      });
    }
  }
  return transport.fetch(request, { authInfo: auth, parsedBody: parsed?.body });
}

type TokenVerifier = (request: Request, bearerToken?: string) => AuthInfo | undefined | Promise<AuthInfo | undefined>;

export function createMcpRequestHandler(verifyToken: TokenVerifier = verifyOpenOakToken) {
  async function handle(request: Request) {
    const parsed = request.method === "POST" ? await parseMcpPost(request) : undefined;
    if (parsed instanceof Response) return parsed;

    let auth: AuthInfo;
    try {
      auth = await verifyBearerToken(request.headers.get("authorization"), {
        resourceMetadataUrl,
        verifier: {
          async verifyAccessToken(token) {
            const info = await verifyToken(request, token);
            if (!info) throw new OAuthError(OAuthErrorCode.InvalidToken, "Invalid token");
            return info;
          },
        },
      });
    } catch (error) {
      return bearerAuthChallengeResponse(error, { requiredScopes: ["openoak:read"], resourceMetadataUrl });
    }
    return scopeAwareTransport(request, auth, parsed);
  }

  return async function handleSecurely(request: Request) {
    const validation = validateMcpRequestTarget(request);
    if (!validation.ok) return forbiddenMcpRequest(validation.reason);
    const response = await handle(request);
    const headers = new Headers(response.headers);
    applyMcpCors(headers, validation.origin);
    return new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers,
    });
  };
}
