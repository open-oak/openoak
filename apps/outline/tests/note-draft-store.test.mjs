import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { IDBFactory, IDBKeyRange } from "fake-indexeddb";
import { createNoteDraftStore, unacknowledgedPatch } from "../lib/note-draft-store.ts";

const alice = { ownerId: "alice", receipt: "alice-receipt" };
const bob = { ownerId: "bob", receipt: "bob-receipt" };
const initial = {
  ownerId: alice.ownerId, noteId: "note", baseRevision: 1, writerId: "tab-a", version: "a1", updatedAt: 1,
  patch: { body: "Offline draft" }, title: "Test", body: "Offline draft",
};

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory();
  globalThis.IDBKeyRange = IDBKeyRange;
});

test("persists drafts across connections and scopes reads and deletion to the owner", async () => {
  const store = createNoteDraftStore();
  const other = { ...initial, ownerId: bob.ownerId, body: "Bob's draft" };
  await store.replace(alice, undefined, initial);
  await store.replace(bob, undefined, other);

  const reopened = createNoteDraftStore();
  assert.deepEqual(await reopened.readNote(alice.ownerId, "note"), initial);
  assert.deepEqual(await reopened.readNote(bob.ownerId, "note"), other);
  assert.equal(await reopened.readNote("unrelated", "note"), undefined);
  assert.equal(await reopened.readNote(alice.ownerId, "other-note"), undefined);
  assert.deepEqual(await reopened.listOwners(), [alice, bob]);

  await reopened.removeOwners([alice.ownerId]);
  assert.equal(await store.readNote(alice.ownerId, "note"), undefined);
  assert.deepEqual(await store.readNote(bob.ownerId, "note"), other);
  assert.deepEqual(await store.listOwners(), [bob]);
});

test("rebases edits made during an in-flight save and clears them after acknowledgement", async () => {
  const store = createNoteDraftStore();
  const sent = { body: "Sent", title: "Test" };
  const patch = unacknowledgedPatch({ ...sent, body: "Edited while saving", color: "coral" }, sent);
  assert.deepEqual(patch, { body: "Edited while saving", color: "coral" });

  const rebased = { ...initial, baseRevision: 2, version: "a2", updatedAt: 2, patch };
  const queued = store.replace(alice, undefined, initial);
  const acknowledged = store.replace(alice, initial, rebased);
  await Promise.all([queued, acknowledged]);
  assert.deepEqual(await store.readNote(alice.ownerId, "note"), rebased);
  await store.replace(alice, rebased, undefined);
  assert.equal(await store.readNote(alice.ownerId, "note"), undefined);
});

test("a stale acknowledgement cannot delete a newer draft from another window", async () => {
  const store = createNoteDraftStore();
  const otherWindow = createNoteDraftStore();
  await store.replace(alice, undefined, initial);
  const continued = { ...initial, version: "a2", updatedAt: 2 };
  const independent = { ...initial, writerId: "tab-b", version: "b2", updatedAt: 3 };
  await store.replace(alice, initial, continued);
  await otherWindow.replace(alice, initial, independent);
  assert.deepEqual(await store.readNote(alice.ownerId, "note"), independent);
  await otherWindow.replace(alice, independent, undefined);
  assert.deepEqual(await otherWindow.readNote(alice.ownerId, "note"), continued);
});

test("rejects unavailable storage and can retry when it is available", async () => {
  const store = createNoteDraftStore();
  const factory = globalThis.indexedDB;
  globalThis.indexedDB = { open() { throw new Error("IndexedDB disabled"); } };
  await assert.rejects(store.readNote(alice.ownerId, "note"), /IndexedDB disabled/);
  await assert.rejects(store.replace(alice, undefined, initial), /IndexedDB disabled/);
  globalThis.indexedDB = factory;
  assert.equal(await store.readNote(alice.ownerId, "note"), undefined);
});
