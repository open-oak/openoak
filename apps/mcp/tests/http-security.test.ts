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

function modernRequest(method: string, params: Record<string, unknown> = {}) {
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
  assert.match(browser.headers.get("www-authenticate") || "", /scope="openoak:read"/);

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

test("valid write calls step up from a read-first 401 to a write-only 403 challenge", async (t) => {
  const calls = t.mock.method(console, "info", () => {});
  const handler = createMcpRequestHandler((_request, token) =>
    token === "test-token" ? authInfo(["openoak:read"]) : undefined);
  const write = () => modernRequest("tools/call", {
    name: "outline_create_note", arguments: { title: "Step-up test", body: "Synthetic note" },
  });
  const challenge = (response: Response) => response.headers.get("www-authenticate") || "";
  const unauthenticated = write();
  unauthenticated.headers.delete("authorization");
  const missing = await handler(unauthenticated);
  assert.equal(missing.status, 401);
  assert.match(challenge(missing), /scope="openoak:read"/);
  assert.match(challenge(missing), /resource_metadata="https:\/\/mcp.openoak.org\/\.well-known\/oauth-protected-resource"/);

  const encoded = write();
  encoded.headers.set("mcp-name", `=?base64?${Buffer.from("outline_create_note").toString("base64")}?=`);
  const legacy = new Request("https://mcp.openoak.org", {
    method: "POST",
    headers: {
      ...canonicalHeaders,
      authorization: "Bearer test-token",
      accept: "application/json, text/event-stream",
      "content-type": "application/json",
      "mcp-protocol-version": "2025-11-25",
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/call", params: {
      name: "outline_create_note", arguments: { title: "Step-up test", body: "Synthetic note" },
    } }),
  });
  for (const request of [write(), encoded, legacy]) {
    const response = await handler(request);
    assert.equal(response.status, 403);
    assert.match(challenge(response), /error="insufficient_scope"/);
    assert.match(challenge(response), /scope="openoak:write"/);
    assert.match(challenge(response), /resource_metadata=/);
  }
  assert.equal(calls.mock.callCount(), 0, "write never reaches the tool runtime");

  const read = await handler(modernRequest("tools/call", { name: "openoak_connection_status" }));
  assert.equal(read.status, 200);
  assert.equal((await read.json()).result.structuredContent.status, "connected");
});

test("valid read tools challenge tokens without the read scope", async () => {
  const handler = createMcpRequestHandler(() => authInfo(["openoak:write"]));
  const response = await handler(modernRequest("tools/call", { name: "openoak_connection_status" }));
  assert.equal(response.status, 403);
  const challenge = response.headers.get("www-authenticate") || "";
  assert.match(challenge, /error="insufficient_scope"/);
  assert.match(challenge, /scope="openoak:read"/);
});

test("modern routing errors precede authentication, scope challenges and throttling", async (t) => {
  const verify = t.mock.fn(() => authInfo(["openoak:read"]));
  const handler = createMcpRequestHandler(verify);
  const makeRequest = () => modernRequest("tools/call", { name: "outline_create_note" });
  for (const [header, value] of [
    ["mcp-protocol-version", null],
    ["mcp-protocol-version", "2025-11-25"],
    ["mcp-protocol-version", "2026-07-28, 2026-07-28"],
    ["mcp-method", null],
    ["mcp-method", "tools/list"],
    ["mcp-name", null],
    ["mcp-name", "openoak_connection_status"],
    ["mcp-name", "=?base64?%%%%?="],
  ] as const) {
    for (const authenticated of [true, false]) {
      const request = makeRequest();
      if (value === null) request.headers.delete(header);
      else request.headers.set(header, value);
      if (!authenticated) request.headers.delete("authorization");
      const response = await handler(request);
      assert.equal(response.status, 400, header);
      assert.equal(response.headers.get("www-authenticate"), null);
      const payload = await response.json();
      assert.equal(payload.id, 1);
      assert.equal(payload.error.code, -32020, header);
    }
  }
  for (const [method, params] of [
    ["tools/call", {}],
    ["prompts/get", { name: "test_prompt" }],
    ["resources/read", { uri: "file:///test-resource" }],
  ] as const) {
    const request = modernRequest(method, params);
    request.headers.set("mcp-name", "unmatched");
    const response = await handler(request);
    assert.equal(response.status, 400, method);
    assert.equal((await response.json()).error.code, -32020, method);
  }
  assert.equal(verify.mock.callCount(), 0);

  const request = makeRequest();
  const body = await request.json();
  body.params._meta["io.modelcontextprotocol/protocolVersion"] = "2027-01-01";
  request.headers.set("mcp-protocol-version", "2027-01-01");
  const unsupported = await handler(new Request(request.url, {
    method: "POST", headers: request.headers, body: JSON.stringify(body),
  }));
  assert.equal(unsupported.status, 400);
  assert.equal((await unsupported.json()).error.code, -32022);
  assert.equal(verify.mock.callCount(), 0);
});

test("modern discovery and listing cache the fixed tool catalog without advertising list changes", async () => {
  const handler = createMcpRequestHandler(() => authInfo(["openoak:read"]));
  const discovery = await handler(modernRequest("server/discover"));
  assert.equal(discovery.status, 200);
  const { result } = await discovery.json();
  assert.equal(result.capabilities.tools.listChanged, false);
  assert.equal(result.capabilities.prompts, undefined);
  assert.equal(result.capabilities.resources, undefined);
  const listing = await handler(modernRequest("tools/list"));
  assert.equal(listing.status, 200);
  for (const response of [result, (await listing.json()).result]) {
    assert.equal(response.ttlMs, 300_000);
    assert.equal(response.cacheScope, "public");
  }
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

test("rejects JSON-RPC batches in both eras before calling any tool", async (t) => {
  const toolLog = t.mock.method(console, "info", () => {});
  const handler = createMcpRequestHandler(() => authInfo(["openoak:read", "openoak:write"]));
  const write = modernRequest("tools/call", {
    name: "outline_create_note", arguments: { title: "Batch test", body: "Synthetic note" },
  });
  const call = await write.json();
  const legacyWrite = { ...call, params: { name: call.params.name, arguments: call.params.arguments } };
  const legacyHeaders = {
    ...canonicalHeaders,
    authorization: "Bearer test-token",
    accept: "application/json, text/event-stream",
    "content-type": "Application/JSON; charset=utf-8",
    "mcp-protocol-version": "2025-11-25",
  };
  for (const [headers, batch] of [
    [write.headers, [call]],
    [legacyHeaders, [{ jsonrpc: "2.0", id: 2, method: "ping" }]],
    [legacyHeaders, [legacyWrite]],
    [legacyHeaders, []],
  ] as const) {
    const response = await handler(new Request(write.url, {
      method: "POST",
      headers,
      body: JSON.stringify(batch),
    }));
    assert.equal(response.status, 400);
    const { jsonrpc, id, error } = await response.json();
    assert.equal(jsonrpc, "2.0");
    assert.equal(id, null);
    assert.equal(error.code, -32600);
  }
  assert.equal(toolLog.mock.callCount(), 0);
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
  assert.equal(second.headers.get("Cache-Control"), "no-store");
  assert.match(second.headers.get("Retry-After") || "", /^(?:[1-9]|[1-5][0-9]|60)$/);
  assert.match(second.headers.get("Content-Type") || "", /^text\/plain/);
  assert.equal(await second.text(), "Too many requests. Try again shortly.");

  const read = await handler(modernRequest("tools/call", { name: "openoak_connection_status", arguments: {} }));
  assert.equal(read.status, 200);
  assert.equal((await read.json()).result.structuredContent.status, "connected");
});

test("the default rate limit mode observes excess requests and still serves them", async (t) => {
  const log = t.mock.method(console, "info", () => {});
  delete process.env.MCP_RATE_LIMIT_MODE;
  process.env.MCP_READ_RATE_LIMIT_PER_MINUTE = "1";
  const handler = createMcpRequestHandler(() => authInfo(["openoak:read"]));
  for (let call = 0; call < 2; call++) {
    const response = await handler(modernRequest("tools/list"));
    assert.equal(response.status, 200);
  }
  assert.equal(log.mock.callCount(), 1);
  assert.match(log.mock.calls[0].arguments[0], /rate_limit_observed/);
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
