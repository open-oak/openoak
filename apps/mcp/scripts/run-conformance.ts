import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { fileURLToPath } from "node:url";

const port = 3962;
const hostname = "127.0.0.1";
const url = `http://${hostname}:${port}`;
const token = "openoak-conformance";
process.env.MCP_RESOURCE_URL = url;
process.env.ACCOUNT_ISSUER_URL = "https://account.example.test";
process.env.MCP_ALLOWED_ORIGINS = url;
process.env.MCP_ALLOWED_HOSTS = `${hostname}:${port}`;
process.env.MCP_RATE_LIMIT_MODE = "observe";
// The fixture has no product data. Use an unreachable synthetic DB address.
process.env.DATABASE_URL = "postgresql://conformance:conformance@127.0.0.1:1/conformance";
process.env.OUTLINE_DATABASE_URL = process.env.DATABASE_URL;
process.env.TODO_DATABASE_URL = process.env.DATABASE_URL;
process.env.KANBAN_DATABASE_URL = process.env.DATABASE_URL;

const { createMcpRequestHandler } = await import("../lib/mcp-request-handler");
const route = await import("../app/route");
const metadata = await import("../app/.well-known/oauth-protected-resource/route");
const handle = createMcpRequestHandler((_request, bearerToken) => {
  if (bearerToken !== token) return undefined;
  return {
    token,
    clientId: "conformance",
    scopes: ["openoak:read", "openoak:write"],
    expiresAt: Math.floor(Date.now() / 1000) + 3600,
    resource: new URL(url),
    extra: { userId: "synthetic-conformance-user" },
  };
});

const server = createServer(async (incoming, outgoing) => {
  const abort = new AbortController();
  outgoing.on("close", () => abort.abort());
  try {
    const method = incoming.method || "GET";
    const init: RequestInit & { duplex?: "half" } = {
      method,
      signal: abort.signal,
    };
    // Headers accepts pairs, including repeated incoming header fields.
    init.headers = Object.entries(incoming.headersDistinct).flatMap(([name, values]) =>
      (values ?? []).map((value): [string, string] => [name, value]));
    if (method === "POST") {
      init.body = Readable.toWeb(incoming) as ReadableStream;
      init.duplex = "half";
    }
    const request = new Request(`${url}${incoming.url || "/"}`, init);
    const path = new URL(request.url).pathname;
    const response = path === "/" ? await (method === "OPTIONS" ? route.OPTIONS(request) : handle(request))
      : path === "/.well-known/oauth-protected-resource" && method === "GET" ? metadata.GET()
        : new Response(null, { status: 404 });
    outgoing.statusCode = response.status;
    response.headers.forEach((value, name) => outgoing.setHeader(name, value));
    if (response.body) {
      await pipeline(Readable.fromWeb(response.body as Parameters<typeof Readable.fromWeb>[0]), outgoing);
    } else {
      outgoing.end();
    }
  } catch (error) {
    if (abort.signal.aborted) return;
    console.error(error);
    if (!outgoing.headersSent) outgoing.statusCode = 500;
    outgoing.end();
  }
});

const require = createRequire(import.meta.url);
const modern = process.argv[2] === "next";
const packageName = modern ? "@modelcontextprotocol/conformance-2026" : "@modelcontextprotocol/conformance";
const packageRoot = dirname(require.resolve(`${packageName}/package.json`));
const preload = fileURLToPath(new URL("./conformance-auth.mjs", import.meta.url));
const full = process.argv[3] === "--full";
const revision = modern ? "2026-07-28" : "2025-11-25";
const smokeScenarios = modern
  ? ["server-stateless", "tools-list", "dns-rebinding-protection", "caching"]
  : ["server-initialize", "ping", "tools-list", "dns-rebinding-protection"];
const selection = full
  ? [modern ? ["--requirements", revision] : ["--spec-version", revision]]
  : smokeScenarios.map((scenario) => [
    "--spec-version", revision, "--scenario", scenario, ...(modern ? ["--force"] : []),
  ]);
const extraArgs = process.argv.slice(full ? 4 : 3);
await new Promise<void>((resolve, reject) => {
  server.once("error", reject);
  server.listen(port, hostname, resolve);
});
try {
  for (const flags of selection) {
    const child = spawn(process.execPath, [
      "--import", preload, join(packageRoot, "dist/index.js"), "server", "--url", url,
      ...flags, ...extraArgs,
    ], { stdio: "inherit" });
    const status = await new Promise<number>((resolve, reject) => {
      child.once("error", reject);
      child.once("exit", (code) => resolve(code ?? 1));
    });
    if (status !== 0) process.exitCode = 1;
  }
} finally {
  server.closeAllConnections();
  await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
}
