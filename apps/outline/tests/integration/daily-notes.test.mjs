import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { createMcpHandler } from "mcp-handler";
import { createOutlineTestDatabase } from "../helpers/database.mjs";

const db = await createOutlineTestDatabase("impl_2b");
process.env.OUTLINE_DATABASE_URL = db.url;
process.env.OUTLINE_DATABASE_SCHEMA = db.schema;
process.env.DATABASE_URL = db.url;
const { prisma } = await import("../../lib/prisma.ts");
const { restoreTrashedNote } = await import("../../lib/note-recovery.ts");
const { outlineDeleteNote, outlineUpdateNote } = await import("../../lib/mcp.ts");
const { getOpenOakToolScope, registerOpenOakTools } = await import("../../../mcp/lib/register-tools.ts");
const handler = createMcpHandler(registerOpenOakTools, { serverInfo: { name: "daily-notes-test", version: "1" } });
const name = "outline_open_daily_note";

test.after(async () => {
  await prisma.$disconnect();
  await db.close();
});

async function call(userId, scopes, args) {
  const protocolVersion = "2026-07-28";
  const request = new Request("http://localhost:3951", {
    method: "POST",
    headers: {
      accept: "application/json",
      "content-type": "application/json",
      "mcp-method": "tools/call",
      "mcp-name": name,
      "mcp-protocol-version": protocolVersion,
    },
    body: JSON.stringify({
      jsonrpc: "2.0", id: 1, method: "tools/call",
      params: {
        name, arguments: args,
        _meta: {
          "io.modelcontextprotocol/protocolVersion": protocolVersion,
          "io.modelcontextprotocol/clientCapabilities": {},
          "io.modelcontextprotocol/clientInfo": { name: "daily-notes-test", version: "1" },
        },
      },
    }),
  });
  request.auth = { token: "fixture", clientId: "test", scopes, extra: { userId } };
  const response = await handler(request);
  assert.equal(response.status, 200);
  const payload = await response.json();
  assert.ok(payload.result?.structuredContent, JSON.stringify(payload));
  return payload.result.structuredContent;
}

test("migrated daily notes handle MCP scopes, owner isolation, races, templates and Trash", async () => {
  const ownerId = randomUUID();
  const otherId = randomUUID();
  const date = "2026-12-08";
  const read = ["openoak:read"];
  const write = ["openoak:write"];
  const create = { date, create: true };

  assert.equal(getOpenOakToolScope(name, { date }), read[0]);
  assert.equal(getOpenOakToolScope(name, create), write[0]);
  assert.equal(getOpenOakToolScope(name, { date: "invalid", create: true }), read[0]);
  assert.deepEqual(await call(ownerId, read, { date }), { status: "not_found", date });
  assert.equal(await prisma.notesProfile.count({ where: { id: ownerId } }), 0);
  assert.equal((await call(ownerId, read, create)).error.code, "insufficient_scope");
  assert.equal((await call(ownerId, write, { date, create: false })).error.code, "insufficient_scope");
  await prisma.notesProfile.create({ data: { id: ownerId, dailyNoteTemplate: "## Meetings\n\n- Agenda" } });

  const results = await Promise.all(Array.from({ length: 8 }, () => call(ownerId, write, create)));
  const { note } = results[0];
  assert.ok(results.every((result) => result.status === "found" && result.note.id === note.id));
  assert.equal(note.title, "Tuesday 8 December 2026");
  assert.equal(note.body, "## Meetings\n\n- Agenda");
  assert.equal(note.revision, 0);
  assert.equal(note.folder.name, "Daily notes");
  assert.equal(await prisma.folder.count({ where: { ownerId } }), 1);

  assert.deepEqual(await call(otherId, read, { date }), { status: "not_found", date });
  const other = await call(otherId, write, create);
  assert.notEqual(other.note.id, note.id);
  assert.equal(other.note.body, "");

  const edited = await outlineUpdateNote(ownerId, { id: note.id, revision: 0, title: "Meeting notes" });
  assert.deepEqual((await call(ownerId, read, { date })).note, edited);
  await outlineDeleteNote(ownerId, { id: note.id, revision: edited.revision });
  const trash = await prisma.noteTrash.findUniqueOrThrow({ where: { noteId: note.id } });
  assert.equal(trash.dailyDate.toISOString().slice(0, 10), date);
  assert.deepEqual(await call(ownerId, read, { date }), { status: "trashed", date });
  assert.deepEqual(await call(ownerId, write, create), { status: "trashed", date });

  const [, duringRestore] = await Promise.all([
    prisma.$transaction((tx) => restoreTrashedNote(tx, ownerId, trash.id)),
    call(ownerId, write, create),
  ]);
  assert.ok(duringRestore.status === "trashed" || duringRestore.note.id === note.id);
  const restored = await call(ownerId, read, { date });
  assert.equal(restored.note.id, note.id);
  assert.equal(restored.note.title, "Meeting notes");
  assert.equal(restored.note.revision, edited.revision + 2);

  await outlineDeleteNote(ownerId, { id: note.id, revision: restored.note.revision });
  await prisma.noteTrash.delete({ where: { noteId: note.id } });
  const replacement = await call(ownerId, write, create);
  assert.notEqual(replacement.note.id, note.id);
  assert.equal((await call(otherId, read, { date })).note.id, other.note.id);
});
