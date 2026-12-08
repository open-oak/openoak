import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test, { after, before } from "node:test";
import { createMcpHandler } from "mcp-handler";
import { SignJWT } from "jose";
import { createOutlineTestDatabase } from "../../../outline/tests/helpers/database.mjs";

const origin = "http://localhost:3941";
const issuer = "http://localhost:3942";
const key = new TextEncoder().encode("outline-agent-edits-synthetic-test-secret");
const owner = "outline-synthetic-owner";
const outsider = "outline-synthetic-outsider";
const client = "verified-client";
const readOnly = ["openoak:read"];
const readWrite = [...readOnly, "openoak:write"];
const markdown = "# Work\r\n\r\n## Today\r\n\r\n- [ ] Ship\r\n  - [X] Verify\r\n\r\n# Home\r\n\r\n## Today\r\n\r\nRest\r\n";
let database, prisma, handler, verify, writeNote, restoreTrashedNote;
let requestId = 0;

before(async () => {
  database = await createOutlineTestDatabase("impl_3d_mcp");
  process.env.DATABASE_URL = database.url;
  process.env.OUTLINE_DATABASE_URL = database.url;
  process.env.OUTLINE_DATABASE_SCHEMA = database.schema;
  ({ prisma } = await import("../../../outline/lib/prisma.ts"));
  ({ writeNote } = await import("../../../outline/lib/note-write.ts"));
  ({ restoreTrashedNote } = await import("../../../outline/lib/note-recovery.ts"));
  ({ verifyOpenOakAccessToken: verify } = await import("../../lib/auth.ts"));
  const { registerOpenOakTools } = await import("../../lib/register-tools.ts");
  handler = createMcpHandler(registerOpenOakTools, { serverInfo: { name: "outline-agent-edits-test", version: "1" } });
});

after(async () => {
  await prisma?.$disconnect();
  await database?.close();
});

async function call(name, args, { userId = owner, clientId = client, scopes = readWrite } = {}) {
  const request = new Request(origin, {
    method: "POST",
    headers: {
      accept: "application/json",
      "content-type": "application/json",
      "mcp-method": "tools/call",
      "mcp-name": name,
      "mcp-protocol-version": "2026-07-28",
    },
    body: JSON.stringify({
      jsonrpc: "2.0", id: ++requestId, method: "tools/call",
      params: {
        name, arguments: args,
        _meta: {
          "io.modelcontextprotocol/protocolVersion": "2026-07-28",
          "io.modelcontextprotocol/clientCapabilities": {},
          "io.modelcontextprotocol/clientInfo": { name: "untrusted-display-name", version: "1" },
        },
      },
    }),
  });
  const jwt = await new SignJWT({ client_id: clientId, scope: scopes.join(" ") })
    .setProtectedHeader({ alg: "HS256" }).setSubject(userId).setIssuer(issuer)
    .setAudience(origin).setIssuedAt().setExpirationTime("1m").sign(key);
  request.auth = await verify(request, jwt, { issuer, resource: origin, key: async () => key, revoked: async () => false });
  assert.equal(request.auth?.clientId, clientId);
  const response = await handler(request);
  assert.equal(response.status, 200);
  const payload = await response.json();
  assert.ok(payload.result?.structuredContent, JSON.stringify(payload));
  assert.equal(payload.result.content[0].type, "text");
  assert.ok(payload.result.content[0].text.length > 0);
  return payload.result;
}

async function success(name, args, auth) {
  const result = await call(name, args, auth);
  assert.ok(!result.isError, JSON.stringify(result.structuredContent));
  return result.structuredContent;
}

async function failure(name, args, code, auth) {
  const result = await call(name, args, auth);
  assert.equal(result.isError, true);
  assert.equal(result.structuredContent.error.code, code);
  return result.structuredContent.error.details;
}

const create = (args, auth) => success("outline_create_note", args, auth);
const read = (id) => success("outline_get_note", { id });
const blocks = (id) => success("outline_read_note_blocks", { id });
const append = (args, auth) => success("outline_append_to_note", args, auth);

test("MCP creates one note on parallel retry and replays the original receipt after newer changes", async () => {
  const input = { title: "Retry note", body: markdown, operationId: "create-once" };
  const results = await Promise.all([create(input), create(input)]);
  const applied = results.find(({ status }) => status === "applied");
  const duplicate = results.find(({ status }) => status === "duplicate");
  assert.ok(applied);
  assert.deepEqual(duplicate, { ...applied, status: "duplicate" });
  assert.equal(applied.clientId, client);
  assert.equal(applied.previousRevision, null);
  assert.equal(await prisma.note.count({ where: { ownerId: owner, title: input.title } }), 1);

  await append({ id: applied.id, revision: 0, operationId: "append-after-create", markdown: "Later." });
  assert.deepEqual(await create(input), duplicate);
  await failure("outline_create_note", { ...input, title: "Changed input" }, "operation_id_reused");
  const legacy = await create({ title: "Legacy create" });
  assert.deepEqual(Object.keys(legacy).sort(), ["id", "revision", "updatedAt", "url"]);
});

test("MCP pages revision-bound blocks and applies append, heading and checklist edits", async () => {
  const note = await create({ body: markdown });
  const first = await success("outline_read_note_blocks", { id: note.id, limit: 2 });
  const second = await success("outline_read_note_blocks", { id: note.id, cursor: first.nextCursor, limit: 2 });
  assert.equal(second.revision, first.revision);
  assert.deepEqual(second.blocks.map(({ kind, checked }) => [kind, checked]), [["task_item", false], ["task_item", true]]);

  const insertion = { id: note.id, revision: 0, operationId: "heading", heading: "Today", markdown: "New entry." };
  const ambiguous = await failure("outline_insert_under_heading", insertion, "invalid");
  assert.deepEqual(ambiguous.candidates, [["Work", "Today"], ["Home", "Today"]]);
  const missing = await failure("outline_insert_under_heading", { ...insertion, heading: "Missing" }, "invalid");
  assert.equal(missing.candidateCount, 4);
  const inserted = await success("outline_insert_under_heading", { ...insertion, heading: ["Work", "Today"] });
  assert.equal(inserted.revision, 1);
  assert.equal((await read(note.id)).body, markdown.replace("# Home", "New entry.\r\n\r\n# Home"));

  const staleCursor = await failure("outline_read_note_blocks", { id: note.id, cursor: first.nextCursor }, "conflict");
  assert.deepEqual(staleCursor, { current: { revision: 1 } });
  const staleTask = { id: note.id, revision: 1, operationId: "stale-ref", ref: second.blocks[0].ref, checked: true };
  assert.deepEqual(await failure("outline_set_checklist_item", staleTask, "conflict"), staleCursor);
  assert.deepEqual(await failure("outline_append_to_note", { id: note.id, revision: 0, operationId: "stale-append", markdown: "Late." }, "conflict"), staleCursor);

  const tasks = (await blocks(note.id)).blocks.filter(({ kind }) => kind === "task_item");
  const set = { id: note.id, revision: 1, operationId: "check", ref: tasks[0].ref, checked: true };
  const checked = await success("outline_set_checklist_item", set);
  assert.equal(checked.previousRevision, 1);
  assert.equal(checked.revision, 2);
  assert.deepEqual(await success("outline_set_checklist_item", set), { ...checked, status: "duplicate" });
  await failure("outline_set_checklist_item", { ...set, checked: false }, "operation_id_reused");
  const after = await read(note.id);
  assert.equal(after.body, markdown.replace("# Home", "New entry.\r\n\r\n# Home").replace("[ ] Ship", "[x] Ship"));

  const ref = (await blocks(note.id)).blocks.find(({ kind }) => kind === "task_item").ref;
  const noOp = await success("outline_set_checklist_item", { ...set, revision: 2, operationId: "no-op", ref });
  assert.equal(noOp.status, "no_op");
  assert.equal(noOp.revision, after.revision);
  assert.equal(noOp.updatedAt, after.updatedAt);

  const appending = { id: note.id, revision: 2, operationId: "append", markdown: "Last." };
  const applied = await append(appending);
  assert.equal((await read(note.id)).body, after.body.replace(/\r\n$/, "\r\n\r\nLast.\r\n"));
  assert.deepEqual(await append(appending), { ...applied, status: "duplicate" });
  await failure("outline_append_to_note", { ...appending, markdown: "Changed" }, "operation_id_reused");
  const saved = await prisma.noteEditReceipt.findUniqueOrThrow({ where: { id: applied.receiptId } });
  assert.equal(saved.ownerId, owner);
  assert.equal(saved.clientId, client);
  assert.equal(saved.noteId, note.id);
  assert.equal(saved.previousBody, after.body);
  assert.equal(saved.tool, "outline_append_to_note");
  assert.match(saved.inputHash, /^[a-f0-9]{64}$/);
});

test("legacy HTML reads as Markdown and the first small edit retains the original stored body", async () => {
  const note = await create();
  const legacy = '<!--open-outline-rich-text--><h2>Legacy</h2><p>Text</p>';
  await prisma.note.update({ where: { id: note.id }, data: { body: legacy } });
  const result = await blocks(note.id);
  assert.deepEqual(result.blocks.map(({ markdown }) => markdown), ["## Legacy", "Text"]);
  const applied = await append({ id: note.id, revision: 0, operationId: "legacy-edit", markdown: "Added." });
  const current = await read(note.id);
  assert.equal(current.body, "## Legacy\n\nText\n\nAdded.");
  const receipt = await prisma.noteEditReceipt.findUniqueOrThrow({ where: { id: applied.receiptId } });
  assert.equal(receipt.previousBody, legacy);
});

test("ownership and write scopes apply to all small edits and replays", async () => {
  const note = await create({ body: "# Tasks\n\n- [ ] Test" });
  const ref = (await blocks(note.id)).blocks.find(({ kind }) => kind === "task_item").ref;
  const input = { id: note.id, operationId: "scope-check", revision: 0 };
  const calls = [
    ["outline_append_to_note", { ...input, markdown: "Add." }],
    ["outline_insert_under_heading", { ...input, heading: "Tasks", markdown: "Add." }],
    ["outline_set_checklist_item", { ...input, ref, checked: true }],
  ];
  await failure("outline_read_note_blocks", { id: note.id }, "not_found", { userId: outsider });
  await success("outline_read_note_blocks", { id: note.id }, { scopes: readOnly });
  for (const [name, args] of calls) {
    await failure(name, args, "not_found", { userId: outsider });
    await failure(name, args, "insufficient_scope", { scopes: readOnly });
  }
  assert.equal(await prisma.noteEditReceipt.count({ where: { noteId: note.id } }), 0);

  const applied = await append(calls[0][1]);
  await failure("outline_append_to_note", calls[0][1], "not_found", { userId: outsider });
  await failure("outline_append_to_note", calls[0][1], "insufficient_scope", { scopes: readOnly });
  const otherClient = await append({ ...calls[0][1], revision: applied.revision }, { clientId: "another-verified-client" });
  const otherOwner = await create({ operationId: "scope-check" }, { userId: outsider });
  assert.equal(otherClient.status, "applied");
  assert.equal(otherOwner.status, "applied");
  assert.equal(otherClient.clientId, "another-verified-client");
});

test("the browser write path and agent write cannot both commit from one revision", async () => {
  const note = await create({ body: "Original." });
  const [web, agent] = await Promise.all([
    prisma.$transaction((tx) => writeNote(tx, { id: note.id, ownerId: owner, expected: { revision: 0 }, changes: { body: "Browser edit." } })),
    call("outline_append_to_note", { id: note.id, revision: 0, operationId: "browser-race", markdown: "Agent edit." }),
  ]);
  assert.equal(web.ok, !!agent.isError);
  const current = await read(note.id);
  assert.equal(current.revision, 1);
  assert.equal(current.body, web.ok ? "Browser edit." : "Original.\n\nAgent edit.");
  assert.equal(await prisma.noteEditReceipt.count({ where: { noteId: note.id } }), web.ok ? 0 : 1);
  if (web.ok) {
    assert.deepEqual(agent.structuredContent.error.details, { current: { revision: 1 } });
  } else {
    assert.equal(web.current.revision, 1);
  }
});

test("oversized edits and receipt failures leave the original note intact", async () => {
  const note = await create({ body: "x".repeat(79_999) });
  const input = { id: note.id, revision: 0, operationId: "oversized", markdown: "more" };
  const details = await failure("outline_append_to_note", input, "invalid");
  assert.deepEqual(details, { field: "body", maxLength: 80_000 });
  assert.equal((await read(note.id)).revision, 0);
  assert.equal(await prisma.noteEditReceipt.count({ where: { noteId: note.id } }), 0);

  const target = await create({ body: "Original." });
  await database.pool.query(`ALTER TABLE "NoteEditReceipt" ADD CONSTRAINT test_receipt_failure CHECK ("operationId" <> 'rollback-test')`);
  try {
    const result = await call("outline_append_to_note", { id: target.id, revision: 0, operationId: "rollback-test", markdown: "Never committed." });
    assert.equal(result.isError, true);
    assert.equal((await read(target.id)).body, "Original.");
    assert.equal((await read(target.id)).revision, 0);
    assert.equal(await prisma.noteEditReceipt.count({ where: { noteId: target.id } }), 0);
  } finally {
    await database.pool.query('ALTER TABLE "NoteEditReceipt" DROP CONSTRAINT test_receipt_failure');
  }
});

test("snapshot retention is bounded, survives restore, and covers permanent deletion", async () => {
  const note = await create({ operationId: "deletion-create" });
  const first = { id: note.id, revision: 0, operationId: "snapshot-0", markdown: "Entry." };
  for (let revision = 0; revision < 12; revision += 1) {
    await append({ ...first, revision, operationId: `snapshot-${revision}` });
  }
  const snapshots = await prisma.noteEditReceipt.findMany({
    where: { noteId: note.id, previousBody: { not: null } },
    orderBy: { revision: "asc" },
  });
  assert.deepEqual(snapshots.map(({ revision }) => revision), [3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
  assert.equal((await append(first)).status, "duplicate");

  await success("outline_delete_note", { id: note.id, revision: 12 });
  await failure("outline_append_to_note", first, "not_found");
  await failure("outline_create_note", { operationId: "deletion-create" }, "not_found");
  assert.equal(await prisma.noteEditReceipt.count({ where: { noteId: note.id } }), 13);
  let trash = await prisma.noteTrash.findUniqueOrThrow({ where: { noteId: note.id } });
  const restored = await prisma.$transaction((tx) => restoreTrashedNote(tx, owner, trash.id));
  assert.equal((await append(first)).status, "duplicate");
  await success("outline_delete_note", { id: note.id, revision: restored.revision });
  trash = await prisma.noteTrash.findUniqueOrThrow({ where: { noteId: note.id } });
  assert.equal((await prisma.noteTrash.deleteMany({ where: { ownerId: outsider, id: trash.id } })).count, 0);
  assert.equal((await prisma.noteTrash.deleteMany({ where: { ownerId: owner, id: trash.id } })).count, 1);
  assert.equal(await prisma.noteEditReceipt.count({ where: { noteId: note.id } }), 0);

  const accountNote = await create({ operationId: "account-removal" });
  await prisma.notesProfile.delete({ where: { id: owner } });
  assert.equal(await prisma.noteEditReceipt.count({ where: { noteId: accountNote.id } }), 0);
});

test("read-only previews bind the write to its note, owner, revision and operation", async () => {
  const note = await create({ body: "Original." });
  const twin = await create({ body: "Original." });
  const foreign = await create({ body: "Original." }, { userId: outsider });
  const operation = { tool: "outline_append_to_note", markdown: "Reviewed." };
  const input = { id: note.id, revision: 0 };
  const preview = await success("outline_preview_edit", { ...input, operation }, { scopes: readOnly });
  assert.match(preview.diff, /\+Reviewed\./);
  assert.equal(preview.truncated, false);
  assert.equal((await read(note.id)).revision, 0);
  assert.equal(await prisma.noteEditReceipt.count({ where: { noteId: note.id } }), 0);
  await failure("outline_preview_edit", { ...input, operation }, "not_found", { userId: outsider });

  const otherPreview = await success("outline_preview_edit", { ...input, id: foreign.id, operation }, { userId: outsider });
  assert.notEqual(otherPreview.previewDigest, preview.previewDigest);
  const write = { ...input, markdown: operation.markdown, operationId: "reviewed", previewDigest: preview.previewDigest };
  await failure(operation.tool, { ...write, markdown: "Changed after preview." }, "invalid");
  await failure(operation.tool, { ...write, id: twin.id }, "invalid");
  await failure(operation.tool, { ...write, id: foreign.id }, "invalid", { userId: outsider });
  await failure(operation.tool, { ...write, previewDigest: otherPreview.previewDigest }, "invalid");
  const applied = await append(write);
  assert.equal(applied.revision, 1);
  assert.equal((await append(write)).status, "duplicate");
  await failure(operation.tool, { ...write, operationId: "wrong-revision", revision: 1 }, "invalid");
  await failure("outline_preview_edit", { ...input, operation }, "conflict");
});

test("heading and checklist previews share the write validation and produce the same result", async () => {
  const note = await create({ body: "# Tasks\n\n- [ ] Test\n\n# Later\n\nRest\n" });
  const heading = { tool: "outline_insert_under_heading", heading: ["Tasks"], markdown: "New entry." };
  const preview = await success("outline_preview_edit", { id: note.id, revision: 0, operation: heading });
  assert.match(preview.diff, /\+New entry\./);
  await success(heading.tool, {
    id: note.id, revision: 0, heading: heading.heading, markdown: heading.markdown,
    operationId: "preview-heading", previewDigest: preview.previewDigest,
  });
  const ref = (await blocks(note.id)).blocks.find(({ kind }) => kind === "task_item").ref;
  const checklist = { tool: "outline_set_checklist_item", ref, checked: true };
  const checked = await success("outline_preview_edit", { id: note.id, revision: 1, operation: checklist });
  assert.match(checked.diff, /\+- \[x\] Test/);
  const noOp = await success("outline_preview_edit", {
    id: note.id, revision: 1, operation: { ...checklist, checked: false },
  });
  assert.equal(noOp.diff, "");
  const write = { id: note.id, revision: 1, ref, checked: true, operationId: "preview-check", previewDigest: checked.previewDigest };
  await failure(checklist.tool, { ...write, checked: false }, "invalid");
  await success(checklist.tool, write);
  assert.equal((await read(note.id)).body, "# Tasks\n\n- [x] Test\n\nNew entry.\n\n# Later\n\nRest\n");
});

test("receipt history is owner scoped and undo is guarded, write scoped, and idempotent", async () => {
  const note = await create({ body: "Original." });
  const applied = await append({ id: note.id, revision: 0, operationId: "undo-target", markdown: "Changed." });
  const list = await success("outline_list_note_edits", { id: note.id }, { scopes: readOnly });
  assert.deepEqual(list.items, [{
    id: applied.receiptId, clientId: client, tool: "outline_append_to_note", source: "mcp",
    appliedAt: applied.appliedAt, previousRevision: 0, revision: 1, summary: "Appended Markdown.", hasEarlierVersion: true,
  }]);
  assert.equal("previousBody" in list.items[0], false);
  await failure("outline_list_note_edits", { id: note.id }, "not_found", { userId: outsider });
  const undo = { receiptId: applied.receiptId, operationId: "undo-current" };
  await failure("outline_undo_edit", undo, "not_found", { userId: outsider });
  await failure("outline_undo_edit", undo, "insufficient_scope", { scopes: readOnly });

  const restored = await success("outline_undo_edit", undo);
  assert.equal(restored.revision, 2);
  assert.equal((await read(note.id)).body, "Original.");
  assert.deepEqual(await success("outline_undo_edit", undo), { ...restored, status: "duplicate" });
  await failure("outline_undo_edit", { ...undo, receiptId: restored.receiptId }, "operation_id_reused");
  const after = await success("outline_list_note_edits", { id: note.id });
  assert.equal(after.items[0].tool, "outline_undo_edit");
  assert.equal(after.items[0].hasEarlierVersion, false);
  assert.equal(after.items[1].hasEarlierVersion, true);
  const conflict = await failure("outline_undo_edit", { ...undo, operationId: "undo-stale" }, "conflict");
  assert.deepEqual(conflict, { current: { revision: 2 } });
  assert.equal((await read(note.id)).body, "Original.");
});

test("edit pages stay bounded and reject a cursor from another note", async () => {
  const note = await create({ body: "- [x] Test" });
  const ref = (await blocks(note.id)).blocks[0].ref;
  for (let index = 0; index < 21; index++) {
    await success("outline_set_checklist_item", { id: note.id, revision: 0, ref, checked: true, operationId: `page-${index}` });
  }
  const first = await success("outline_list_note_edits", { id: note.id });
  const last = await success("outline_list_note_edits", { id: note.id, cursor: first.nextCursor });
  assert.equal(first.items.length, 20);
  assert.equal(last.items.length, 1);
  assert.equal(last.nextCursor, undefined);
  assert.equal(new Set([...first.items, ...last.items].map(({ id }) => id)).size, 21);
  const other = await create();
  await failure("outline_list_note_edits", { id: other.id, cursor: first.nextCursor }, "invalid");
});

test("source migration backfills existing receipts and keeps them readable by old code", async () => {
  const note = await create({ operationId: "source-migration-fixture" });
  const migration = await readFile(new URL("../../../outline/prisma/migrations/20261208230000_note_edit_receipt_source/migration.sql", import.meta.url), "utf8");
  const sql = await database.pool.connect();
  try {
    await sql.query("BEGIN");
    await sql.query('ALTER TABLE "NoteEditReceipt" DROP COLUMN "source"; DROP TYPE "NoteEditSource"');
    await sql.query(migration);
    const migrated = await sql.query('SELECT "source", "clientId", "operationId" FROM "NoteEditReceipt" WHERE id = $1', [note.receiptId]);
    assert.deepEqual(migrated.rows, [{ source: "mcp", clientId: client, operationId: "source-migration-fixture" }]);
  } finally {
    await sql.query("ROLLBACK");
    sql.release();
  }
});
