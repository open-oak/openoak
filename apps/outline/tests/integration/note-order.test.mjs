import assert from "node:assert/strict";
import test from "node:test";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../../generated/prisma/client.ts";
import { firstAppendRank, lockNoteOrder, moveNoteInOrder } from "../../lib/note-order.ts";
import { NOTE_PAGE_SIZE } from "../../lib/note-pagination.ts";
import { NOTE_RANK_STEP } from "../../lib/note-ranks.ts";
import { writeNote } from "../../lib/note-write.ts";
import { restoreTrashedNote } from "../../lib/note-recovery.ts";
import { postgresConnectionConfig } from "../../lib/postgres-connection.ts";
import { createOutlineTestDatabase } from "../helpers/database.mjs";

test("note ranks across pages, legacy ties, concurrent writes and owners", async (t) => {
  const db = await createOutlineTestDatabase("impl_2e");
  const previousSchema = process.env.OUTLINE_DATABASE_SCHEMA;
  process.env.OUTLINE_DATABASE_SCHEMA = db.schema;
  const prisma = new PrismaClient({
    adapter: new PrismaPg(postgresConnectionConfig(db.url), { schema: db.schema }),
  });
  t.after(async () => {
    try {
      await prisma.$disconnect();
      await db.close();
    } finally {
      if (previousSchema === undefined) delete process.env.OUTLINE_DATABASE_SCHEMA;
      else process.env.OUTLINE_DATABASE_SCHEMA = previousSchema;
    }
  });

  const ownerId = "owner";
  const outsider = "outsider";
  const where = { ownerId };
  const transaction = (callback) => prisma.$transaction(callback, { isolationLevel: "ReadCommitted" });
  const move = (id, edge, anchorId) => transaction((tx) => moveNoteInOrder(tx, ownerId, { id, edge, anchorId }));
  const sorted = () => prisma.note.findMany({
    where,
    orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }, { id: "asc" }],
  });
  const ids = (notes) => notes.map(({ id }) => id);
  const createdAt = new Date("2026-01-01");
  const fixture = Array.from({ length: 205 }, (_, i) => ({
    id: "note-" + String(i).padStart(3, "0"),
    title: "Test note " + i,
    sortOrder: i * NOTE_RANK_STEP,
    ownerId,
    createdAt,
  }));

  await prisma.notesProfile.createMany({ data: [{ id: ownerId }, { id: outsider }] });
  await prisma.note.createMany({ data: [...fixture, { id: "other", title: "Other owner", ownerId: outsider }] });

  await t.test("start, middle and end change only the moving note's rank", async () => {
    const original = await sorted();
    assert.equal(await move("note-100", "before", "note-000"), true);
    assert.equal(await move("note-002", "after", "note-204"), true);
    assert.equal(await move("note-150", "before", "note-121"), true);
    const notes = await sorted();
    assert.equal(notes.length, 205);
    assert.equal(notes[0].id, "note-100");
    assert.equal(notes.at(-1).id, "note-002");
    const middle = notes.findIndex(({ id }) => id === "note-150");
    assert.deepEqual(ids(notes.slice(middle - 1, middle + 2)), ["note-120", "note-150", "note-121"]);
    const byId = new Map(notes.map((note) => [note.id, note]));
    assert.deepEqual(ids(original.filter((note) => note.sortOrder !== byId.get(note.id).sortOrder)),
      ["note-002", "note-100", "note-150"]);
    assert.ok(original.every((note) => +note.updatedAt === +byId.get(note.id).updatedAt));
  });

  await t.test("moves cross the boundary in both directions", async () => {
    const original = ids(await sorted());
    const lastOnPageOne = original[NOTE_PAGE_SIZE - 1];
    const firstOnPageTwo = original[NOTE_PAGE_SIZE];
    assert.equal(await move(lastOnPageOne, "after", firstOnPageTwo), true);
    assert.deepEqual(ids(await sorted()).slice(NOTE_PAGE_SIZE - 1, NOTE_PAGE_SIZE + 1), [firstOnPageTwo, lastOnPageOne]);
    assert.equal(await move(lastOnPageOne, "before", firstOnPageTwo), true);
    assert.deepEqual(ids(await sorted()), original);
  });

  await t.test("legacy ties trigger a deterministic rebalance and preserve timestamps", async () => {
    const a = await prisma.note.findUniqueOrThrow({ where: { id: "note-120" } });
    await prisma.note.updateMany({
      where: { id: { in: ["note-121", "note-150"] } },
      data: { sortOrder: a.sortOrder },
    });
    const before = await sorted();
    const expected = ids(before).filter((id) => id !== "note-200");
    expected.splice(expected.indexOf("note-121"), 0, "note-200");
    assert.equal(await move("note-200", "before", "note-121"), true);
    const after = await sorted();
    assert.deepEqual(ids(after), expected);
    assert.equal(new Set(after.map((note) => note.sortOrder)).size, after.length);
    assert.ok(after.every((note) => +note.updatedAt === +before.find(({ id }) => id === note.id).updatedAt));
  });

  await t.test("concurrent moves to the same gap preserve distinct ranks", async () => {
    const moving = ["note-003", "note-004", "note-005", "note-006"];
    assert.deepEqual(await Promise.all(moving.map((id) => move(id, "after", "note-099"))),
      [true, true, true, true]);
    const after = await sorted();
    const anchor = after.findIndex(({ id }) => id === "note-099");
    assert.deepEqual(ids(after.slice(anchor + 1, anchor + 5)).sort(), moving);
    assert.equal(new Set(after.map((note) => note.sortOrder)).size, after.length);
  });

  await t.test("concurrent appends and restore have unique ranks after exhaustion", async () => {
    const notes = await sorted();
    await prisma.note.update({ where: { id: notes.at(-1).id }, data: { sortOrder: 2_147_483_647 } });
    const target = await prisma.note.findUniqueOrThrow({ where: { id: "note-010" } });
    const trashed = await transaction((tx) => writeNote(tx, {
      ownerId, id: target.id, expected: { revision: target.revision }, trash: true,
    }));
    assert.equal(trashed.ok, true);
    const trash = await prisma.noteTrash.findUniqueOrThrow({ where: { noteId: "note-010" } });
    const append = (id) => transaction(async (tx) => {
      await lockNoteOrder(tx, ownerId);
      return tx.note.create({ data: { id, title: id, ownerId, sortOrder: await firstAppendRank(tx, ownerId) } });
    });
    await Promise.all([
      append("new-note-a"),
      transaction((tx) => restoreTrashedNote(tx, ownerId, trash.id)),
      append("new-note-b"),
    ]);
    const after = await sorted();
    assert.deepEqual(ids(after.slice(-3)).sort(), ["new-note-a", "new-note-b", "note-010"]);
    assert.equal(new Set(after.map((note) => note.sortOrder)).size, after.length);
    assert.equal(await prisma.noteTrash.count(), 0);
  });

  await t.test("owner checks apply to both IDs before any ranks change", async () => {
    const before = await sorted();
    assert.equal(await move("other", "after", "note-099"), false);
    assert.equal(await move("note-099", "after", "other"), false);
    assert.equal(await move("note-099", "after", "missing"), false);
    assert.equal(await move("note-099", "after", "note-099"), false);
    assert.deepEqual(await sorted(), before);
    assert.equal((await prisma.note.findUniqueOrThrow({ where: { id: "other" } })).sortOrder, 0);
  });
});
