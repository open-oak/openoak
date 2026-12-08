import assert from "node:assert/strict";
import test from "node:test";
import type { AuthInfo } from "@modelcontextprotocol/server";

import { OPTIONS } from "../app/route";
import { createMcpRequestHandler } from "../lib/mcp-request-handler";
import { checkMcpRateLimit, resetMcpRateLimitsForTests } from "../lib/rate-limit";
import { getOpenOakToolScope } from "../lib/register-tools";

const canonicalHeaders = { host: "mcp.openoak.org" };

function authInfo(scopes: string[]): AuthInfo {
  return {
    token: "test-token",
    clientId: "https://client.example/mcp.json",
    scopes,
    expiresAt: Math.floor(Date.now() / 1000) + 60,
    resource: new URL("https://mcp.openoak.org"),
    extra: { userId: "user-1", requestId: "request-1" },
  };
}

function modernRequest(method: "tools/call" | "tools/list", params: Record<string, unknown> = {}) {
  return new Request("https://mcp.openoak.org", {
    method: "POST",
    headers: {
      ...canonicalHeaders,
      authorization: "Bearer test-token",
      accept: "application/json",
      "content-type": "application/json",
      "mcp-method": method,
      ...(typeof params.name === "string" ? { "mcp-name": params.name } : {}),
      "mcp-protocol-version": "2026-07-28",
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method,
      params: {
        ...params,
        _meta: {
          "io.modelcontextprotocol/protocolVersion": "2026-07-28",
          "io.modelcontextprotocol/clientCapabilities": {},
          "io.modelcontextprotocol/clientInfo": { name: "openoak-http-test", version: "1" },
        },
      },
    }),
  });
}

function enforceRateLimits(read: string, write: string) {
  process.env.MCP_RATE_LIMIT_MODE = "enforce";
  process.env.MCP_READ_RATE_LIMIT_PER_MINUTE = read;
  process.env.MCP_WRITE_RATE_LIMIT_PER_MINUTE = write;
}

test.afterEach(() => {
  delete process.env.MCP_RATE_LIMIT_MODE;
  delete process.env.MCP_READ_RATE_LIMIT_PER_MINUTE;
  delete process.env.MCP_WRITE_RATE_LIMIT_PER_MINUTE;
  resetMcpRateLimitsForTests();
});

test("rejects an unapproved host before authentication", async () => {
  const handler = createMcpRequestHandler(() => undefined);
  const response = await handler(new Request("https://evil.example", {
    headers: { host: "evil.example" },
  }));
  assert.equal(response.status, 403);
  assert.equal((await response.json()).error_description, "Unapproved MCP host.");
});

test("rejects malformed and unapproved browser origins", async () => {
  const handler = createMcpRequestHandler(() => undefined);
  for (const origin of ["null", "https://evil.example", "https://chatgpt.com/path"]) {
    const response = await handler(new Request("https://mcp.openoak.org", {
      headers: { ...canonicalHeaders, origin },
    }));
    assert.equal(response.status, 403, origin);
  }
});

test("supports approved browser and originless native clients without wildcard CORS", async () => {
  const handler = createMcpRequestHandler(() => undefined);
  const browser = await handler(new Request("https://mcp.openoak.org", {
    headers: { ...canonicalHeaders, origin: "https://chatgpt.com" },
  }));
  assert.equal(browser.status, 401);
  assert.equal(browser.headers.get("access-control-allow-origin"), "https://chatgpt.com");
  assert.match(browser.headers.get("vary") || "", /Origin/);
  assert.match(browser.headers.get("www-authenticate") || "", /scope="openoak:read openoak:write"/);

  const native = await handler(new Request("https://mcp.openoak.org", { headers: canonicalHeaders }));
  assert.equal(native.status, 401);
  assert.equal(native.headers.get("access-control-allow-origin"), null);
  assert.match(native.headers.get("vary") || "", /Origin/);
});

test("preflight advertises modern routing headers and echoes only approved origins", async () => {
  const response = OPTIONS(new Request("https://mcp.openoak.org", {
    method: "OPTIONS",
    headers: { ...canonicalHeaders, origin: "https://claude.ai" },
  }));
  assert.equal(response.status, 204);
  assert.equal(response.headers.get("access-control-allow-origin"), "https://claude.ai");
  assert.match(response.headers.get("access-control-allow-headers") || "", /Mcp-Method/);
  assert.match(response.headers.get("access-control-allow-headers") || "", /Mcp-Name/);
  assert.match(response.headers.get("access-control-allow-headers") || "", /MCP-Protocol-Version/);
});

test("read-only tokens receive an HTTP insufficient_scope challenge for write tools", async () => {
  const handler = createMcpRequestHandler(() => authInfo(["openoak:read"]));
  for (const name of ["todo_create_task", "kanban_v2_apply_operation", "outline_undo_edit"]) {
    const response = await handler(modernRequest("tools/call", { name, arguments: {} }));
    assert.equal(response.status, 403, name);
    const challenge = response.headers.get("www-authenticate") || "";
    assert.match(challenge, /insufficient_scope/, name);
    assert.match(challenge, /scope="openoak:write"/, name);
    assert.match(challenge, /resource_metadata=/, name);
  }
});

test("creating a daily note requires an HTTP write scope challenge", async () => {
  const handler = createMcpRequestHandler(() => authInfo(["openoak:read"]));
  const name = "outline_open_daily_note";
  const create = await handler(modernRequest("tools/call", {
    name, arguments: { date: "2026-12-08", create: true },
  }));
  assert.equal(create.status, 403);
  assert.match(create.headers.get("www-authenticate") || "", /scope="openoak:write"/);
  const invalid = await handler(modernRequest("tools/call", { name, arguments: { date: "invalid", create: true } }));
  assert.equal(invalid.status, 200);
  assert.equal((await invalid.json()).result.isError, true);
});

test("modular Kanban calls exhaust the write budget and leave the read budget available", async () => {
  enforceRateLimits("1", "1");
  const handler = createMcpRequestHandler(() => authInfo(["openoak:read", "openoak:write"]));
  // An empty input lets the call reach transport validation without writing to a database.
  const operation = { name: "kanban_v2_apply_operation", arguments: {} };
  const first = await handler(modernRequest("tools/call", operation));
  assert.equal(first.status, 200);
  assert.equal((await first.json()).result.isError, true);

  const second = await handler(modernRequest("tools/call", operation));
  assert.equal(second.status, 429);
  assert.equal(second.headers.get("RateLimit-Limit"), "1");
  assert.equal(second.headers.get("RateLimit-Remaining"), "0");

  const read = await handler(modernRequest("tools/call", { name: "openoak_connection_status", arguments: {} }));
  assert.equal(read.status, 200);
  assert.equal((await read.json()).result.structuredContent.status, "connected");
});

test("every advertised tool uses the rate budget for its required scope", async (t) => {
  enforceRateLimits("1", "2");
  t.mock.method(console, "info", () => {});
  const auth = authInfo(["openoak:read", "openoak:write"]);
  const handler = createMcpRequestHandler(() => auth);
  const list = await handler(modernRequest("tools/list"));
  assert.equal(list.status, 200);
  const { result: { tools } } = await list.json();

  // Exhaust both budgets so each call identifies its bucket without running the tool.
  const request = modernRequest("tools/list");
  request.auth = auth;
  checkMcpRateLimit(request, "openoak:write");
  checkMcpRateLimit(request, "openoak:write");

  for (const { name, annotations } of tools) {
    const scope = getOpenOakToolScope(name);
    const readsByDefault = annotations.readOnlyHint || name === "outline_open_daily_note";
    assert.equal(scope, readsByDefault ? "openoak:read" : "openoak:write", name);
    const response = await handler(modernRequest("tools/call", { name, arguments: {} }));
    assert.equal(response.status, 429, name);
    assert.equal(response.headers.get("RateLimit-Limit"), scope === "openoak:write" ? "2" : "1", name);
  }
});
