import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { createOutlineTestDatabase } from "../helpers/database.mjs";

const db = await createOutlineTestDatabase("impl_2c_links");
Object.assign(process.env, {
  OUTLINE_DATABASE_URL: db.url,
  OUTLINE_DATABASE_SCHEMA: db.schema,
  OUTLINE_PUBLIC_URL: "https://notes.example.test",
});
let prisma;
try {
  ({ prisma } = await import("../../lib/prisma.ts"));
  const { outlineCreateNote, outlineDeleteNote, outlineGetNote, outlineUpdateNote } = await import("../../lib/mcp.ts");
  const { restoreTrashedNote } = await import("../../lib/note-recovery.ts");
  const { writeNote } = await import("../../lib/note-write.ts");
  const ownerId = "owner";
  const otherId = "other";
  const target = await outlineCreateNote(ownerId, { title: "Target" });
  const alternate = await outlineCreateNote(ownerId, { title: "Alternate" });
  const link = (id) => `[A link](${process.env.OUTLINE_PUBLIC_URL}/?note=${id})`;
  const source = await outlineCreateNote(ownerId, { title: "Source", body: link(target.id) });
  await outlineCreateNote(otherId, { title: "Private source", body: link(target.id) });
  const readBacklinks = async (id) => (await outlineGetNote(ownerId, id)).backlinks;
  const sourceLink = { id: source.id, title: source.title };

  assert.deepEqual(await readBacklinks(target.id), [sourceLink]);
  await outlineUpdateNote(ownerId, { id: target.id, revision: target.revision, title: "Renamed target" });
  assert.equal((await outlineGetNote(ownerId, target.id)).title, "Renamed target");
  assert.deepEqual(await readBacklinks(target.id), [sourceLink]);
  await assert.rejects(outlineGetNote(otherId, target.id), { code: "not_found" });
  await assert.rejects(prisma.noteLink.create({
    data: { ownerId: otherId, sourceId: source.id, targetId: target.id },
  }), { code: "P2003" });

  // One of two concurrent changes wins. Its link rows must match its body.
  const updates = await Promise.allSettled([target.id, alternate.id].map((id) =>
    outlineUpdateNote(ownerId, { id: source.id, revision: source.revision, body: link(id) })));
  assert.equal(updates.filter((result) => result.status === "fulfilled").length, 1);
  assert.equal(updates.find((result) => result.status === "rejected").reason.code, "conflict");
  const winner = updates[0].status === "fulfilled" ? target : alternate;
  const loser = winner === target ? alternate : target;
  assert.deepEqual(await readBacklinks(winner.id), [sourceLink]);
  assert.deepEqual(await readBacklinks(loser.id), []);

  const saved = await outlineGetNote(ownerId, source.id);
  await assert.rejects(prisma.$transaction(async (tx) => {
    const written = await writeNote(tx, { id: source.id, ownerId, expected: { revision: saved.revision }, changes: { body: link(loser.id) } });
    assert.equal(written.ok, true);
    assert.equal(await tx.noteLink.count({ where: { ownerId, sourceId: source.id, targetId: loser.id } }), 1);
    throw new Error("Roll back body and links");
  }), /Roll back body and links/);
  assert.equal((await outlineGetNote(ownerId, source.id)).body, saved.body);
  assert.deepEqual(await readBacklinks(winner.id), [sourceLink]);
  assert.deepEqual(await readBacklinks(loser.id), []);

  async function trashSource(revision) {
    await outlineDeleteNote(ownerId, { id: source.id, revision });
    assert.deepEqual(await readBacklinks(winner.id), []);
    assert.equal(await prisma.noteLink.count({ where: { sourceId: source.id } }), 0);
    return prisma.noteTrash.findUniqueOrThrow({ where: { noteId: source.id } });
  }
  const trashed = await trashSource(saved.revision);
  const restored = await prisma.$transaction((tx) => restoreTrashedNote(tx, ownerId, trashed.id));
  assert.deepEqual(await readBacklinks(winner.id), [sourceLink]);
  const purged = await trashSource(restored.revision);
  await prisma.noteTrash.delete({ where: { id: purged.id } });
  assert.equal(await prisma.noteLink.count({ where: { sourceId: source.id } }), 0);

  const legacy = await prisma.note.create({ data: { ownerId, title: "Existing note", body: link(target.id) } });
  assert.deepEqual(await readBacklinks(target.id), []);
  await outlineUpdateNote(ownerId, { id: legacy.id, revision: legacy.revision, title: "Saved existing note" });
  assert.deepEqual(await readBacklinks(target.id), [{ id: legacy.id, title: "Saved existing note" }]);

  const existing = await prisma.note.create({ data: { ownerId, title: "Backfill fixture", body: link(alternate.id) } });
  const script = new URL("../../scripts/backfill-note-links.ts", import.meta.url);
  await promisify(execFile)(process.execPath, ["--import", "tsx", script.pathname]);
  await promisify(execFile)(process.execPath, ["--import", "tsx", script.pathname]);
  assert.deepEqual(await readBacklinks(alternate.id), [{ id: existing.id, title: existing.title }]);
  assert.equal((await outlineGetNote(ownerId, existing.id)).revision, existing.revision);
  console.log("Note link migration, guarded writes, ownership, Trash, restore, purge and backfill passed");
} finally {
  await prisma?.$disconnect();
  await db.close();
}
