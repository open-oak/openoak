import assert from "node:assert/strict";
import test from "node:test";

import type { CallToolResult } from "@modelcontextprotocol/server";
import { OPENOAK_OUTPUT_SCHEMAS } from "../lib/register-tools";
import { runTool } from "../lib/tool-runtime";

function textResult(result: CallToolResult): unknown {
  const block = result.content[0];
  assert.equal(block.type, "text");
  return JSON.parse(block.text);
}

function context(scopes: string[]) {
  return {
    http: {
      authInfo: {
        token: "not-logged",
        clientId: "client-1",
        scopes,
        expiresAt: Math.floor(Date.now() / 1_000) + 60,
        extra: { userId: "user-1", requestId: "request-1" },
      },
    },
  } as never;
}

test("enforces write scope before invoking a mutation", async () => {
  let called = false;
  const result = await runTool(
    "outline_update_note",
    "openoak:write",
    context(["openoak:read"]),
    async () => {
      called = true;
      return {};
    },
  );
  assert.equal(called, false);
  assert.equal(result.isError, true);
  const structured = result.structuredContent as { error: { code: string } };
  assert.equal(structured.error.code, "insufficient_scope");
  assert.deepEqual(textResult(result), result.structuredContent);
});

test("returns structured content while logs remain content-free", async () => {
  const lines: string[] = [];
  const originalInfo = console.info;
  console.info = (...values: unknown[]) => lines.push(values.join(" "));
  try {
    const result = await runTool(
      "outline_create_note",
      "openoak:write",
      context(["openoak:write"]),
      async (userId) => ({ id: "note-1", title: "private title", body: "private body", userId }),
    );
    assert.equal(result.isError, undefined);
    assert.equal((result.structuredContent as { id: string }).id, "note-1");
    assert.deepEqual(textResult(result), result.structuredContent);
  } finally {
    console.info = originalInfo;
  }
  assert.equal(lines.length, 1);
  assert.doesNotMatch(lines[0], /private title|private body|note-1/);
  assert.deepEqual(Object.keys(JSON.parse(lines[0])).sort(), ["durationMs", "outcome", "requestId", "toolName"]);
});

test("preserves safe conflict details without exposing unexpected errors", async () => {
  const conflict = await runTool(
    "todo_update_task",
    "openoak:write",
    context(["openoak:write"]),
    async () => {
      throw Object.assign(new Error("The task changed after it was read."), {
        code: "conflict",
        details: { currentUpdatedAt: "2026-08-13T10:00:00.000Z" },
      });
    },
  );
  assert.equal((conflict.structuredContent as { error: { code: string } }).error.code, "conflict");

  const unexpected = await runTool(
    "todo_get_task",
    "openoak:read",
    context(["openoak:read"]),
    async () => {
      throw new Error("database password appeared here");
    },
  );
  assert.equal(
    (unexpected.structuredContent as { error: { message: string } }).error.message,
    "The OpenOak operation could not be completed.",
  );
  assert.doesNotMatch(JSON.stringify(unexpected), /database password/);
});

const note = {
  id: "note-1",
  revision: 1,
  backlinks: [{ id: "note-2", title: "Linking note" }],
  title: "Test note",
  body: "# Heading\n\n- [ ] Review café notes 🌳\n".repeat(2_000),
  color: "default",
  sortOrder: 0,
  folder: null,
  createdAt: "2026-08-13T10:00:00.000Z",
  updatedAt: "2026-08-13T10:00:00.000Z",
  url: "https://outline.openoak.org/?note=note-1",
};

test("a text-only client gets the complete Outline body and all output fields", async () => {
  const result = await runTool("outline_get_note", "openoak:read", context(["openoak:read"]), async () => note);
  assert.equal(result.isError, undefined);
  const fromText = OPENOAK_OUTPUT_SCHEMAS.outline_get_note.parse(textResult(result));
  assert.deepEqual(fromText, note);
  assert.deepEqual(result.structuredContent, note);
});

test("rejects a note when the combined encoded byte size exceeds the budget", async () => {
  // Either copy alone fits. JSON escaping and multibyte characters make the combined result too large.
  const body = '\n"漢'.repeat(40_000);
  const oversized = { ...note, body };
  assert.ok(Buffer.byteLength(JSON.stringify(oversized)) < 512 * 1024);
  const result = await runTool("outline_get_note", "openoak:read", context(["openoak:read"]), async () => oversized);
  assert.equal(result.isError, true);
  assert.deepEqual(textResult(result), result.structuredContent);
  assert.equal((result.structuredContent as { error: { code: string } }).error.code, "too_large");
  assert.doesNotMatch(JSON.stringify(result), /漢/);
});
