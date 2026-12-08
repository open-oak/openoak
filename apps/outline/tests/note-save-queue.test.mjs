import assert from "node:assert/strict";
import test from "node:test";
import { createSaveQueue } from "../lib/note-save-queue.ts";

/** Minimal controllable clock: timers only fire when the test advances them. */
function fakeTimers() {
  let nextId = 1;
  const scheduled = new Map();

  return {
    timers: {
      set(callback, delayMs) {
        const id = nextId++;
        scheduled.set(id, { callback, at: delayMs });
        return id;
      },
      clear(id) {
        scheduled.delete(id);
      },
    },
    pending: () => scheduled.size,
    runAll() {
      const due = [...scheduled.entries()];
      scheduled.clear();
      for (const [, entry] of due) entry.callback();
    },
  };
}

function setup({ save, canSend } = {}) {
  const clock = fakeTimers();
  const saved = [];
  const queue = createSaveQueue({
    delayMs: 650,
    timers: clock.timers,
    canSend,
    save:
      save ??
      ((id, patch) => {
        saved.push({ id, patch });
      }),
  });
  return { clock, saved, queue };
}

test("a patch is held until the debounce fires, then sent once", () => {
  const { clock, saved, queue } = setup();

  queue.queue("a", { title: "One" });
  assert.deepEqual(saved, []);

  clock.runAll();
  assert.deepEqual(saved, [{ id: "a", patch: { title: "One" } }]);

  clock.runAll();
  assert.equal(saved.length, 1, "an empty queue must not send again");
});

test("patches for the same note merge into a single save", () => {
  const { clock, saved, queue } = setup();

  queue.queue("a", { title: "One" });
  queue.queue("a", { body: "Body" });
  queue.queue("a", { title: "Two" });
  clock.runAll();

  assert.deepEqual(saved, [{ id: "a", patch: { title: "Two", body: "Body" } }]);
});

test("each note keeps its own timer", () => {
  const { clock, saved, queue } = setup();

  queue.queue("a", { title: "A" });
  queue.queue("b", { title: "B" });
  assert.equal(clock.pending(), 2);

  clock.runAll();
  assert.deepEqual(
    saved.map((entry) => entry.id).sort(),
    ["a", "b"]
  );
});

test("cancel drops one note's pending text and leaves the others queued", () => {
  const { clock, saved, queue } = setup();

  queue.queue("a", { title: "Keep typing" });
  queue.queue("b", { title: "About to be deleted" });

  assert.equal(queue.cancel("b"), true);
  assert.equal(queue.cancel("b"), false, "cancelling twice reports nothing dropped");
  assert.equal(queue.isPending("a"), true);

  clock.runAll();
  assert.deepEqual(saved, [{ id: "a", patch: { title: "Keep typing" } }]);
});

test("flush sends one note immediately and cancels its timer", () => {
  const { clock, saved, queue } = setup();

  queue.queue("a", { body: "Now" });
  queue.flush("a");

  assert.deepEqual(saved, [{ id: "a", patch: { body: "Now" } }]);
  assert.equal(clock.pending(), 0, "the debounce timer must not fire a second save");

  clock.runAll();
  assert.equal(saved.length, 1);
});

test("flushing a note with nothing pending does nothing", () => {
  const { saved, queue } = setup();
  queue.flush("a");
  assert.deepEqual(saved, []);
});

test("flushAll sends every note that still has unsaved text", () => {
  const { saved, queue } = setup();

  queue.queue("a", { title: "A" });
  queue.queue("b", { title: "B" });
  queue.queue("c", { title: "C" });
  queue.cancel("b");
  queue.flushAll();

  assert.deepEqual(
    saved.map((entry) => entry.id).sort(),
    ["a", "c"]
  );
  assert.deepEqual(queue.pendingIds(), []);
});

test("isBusy covers both queued and in-flight saves", async () => {
  let release;
  const blocked = new Promise((resolve) => {
    release = resolve;
  });
  const { queue } = setup({ save: () => blocked });

  assert.equal(queue.isBusy(), false);

  queue.queue("a", { title: "A" });
  assert.equal(queue.isBusy(), true, "queued but not sent");

  queue.flush("a");
  assert.equal(queue.isBusy(), true, "sent but not acknowledged");

  release();
  await blocked;
  await Promise.resolve();
  assert.equal(queue.isBusy(), false);
});

test("later patches merge while the current save is in flight", async () => {
  let release;
  const blocked = new Promise((resolve) => { release = resolve; });
  const calls = [];
  const { queue, clock } = setup({ save: (id, patch) => {
    calls.push({ id, patch });
    if (calls.length === 1) return blocked;
  } });

  queue.queue("a", { title: "First" });
  queue.flush("a");
  queue.queue("a", { title: "Second" });
  clock.runAll();
  queue.queue("a", { body: "Waiting text" });
  queue.flush("a");
  queue.queue("b", { title: "Another note" });
  queue.flushAll();
  assert.deepEqual(calls, [
    { id: "a", patch: { title: "First" } },
    { id: "b", patch: { title: "Another note" } },
  ]);
  assert.equal(queue.isBusy(), true);

  release();
  await blocked;
  await Promise.resolve();
  assert.deepEqual(calls[2], { id: "a", patch: { title: "Second", body: "Waiting text" } });
  assert.equal(queue.isBusy(), false);
});

test("rejection retains each failed draft and merges later edits for retry", async () => {
  let reject;
  const blocked = new Promise((_, loseConnection) => { reject = loseConnection; });
  const calls = [];
  const { queue } = setup({ save: (id, patch) => {
    calls.push({ id, patch });
    if (calls.length === 1) return blocked;
    if (id === "b") return { ok: false, error: "Validation failed" };
  } });

  queue.queue("a", { title: "Original", body: "Original text" });
  queue.flush("a");
  queue.queue("a", { body: "Later text" });
  queue.queue("b", { title: "Independent draft" });
  queue.flushAll();
  reject(new Error("offline"));
  await blocked.catch(() => {});
  assert.deepEqual(queue.failure("a").patch, { title: "Original", body: "Later text" });
  assert.equal(queue.failure("b").reason.error, "Validation failed");
  assert.equal(queue.isBusy(), true);

  queue.queue("a", { title: "Updated" });
  queue.flushAll();
  assert.equal(calls.length, 2);
  queue.reconnect();
  assert.deepEqual(calls[2], { id: "a", patch: { title: "Updated", body: "Later text" } });
  await Promise.resolve();
  assert.equal(queue.failure("a"), undefined);
  assert.ok(queue.failure("b"));
});

test("Trash can wait for an in-flight save without sending the remaining draft", async () => {
  let release;
  const blocked = new Promise((resolve) => { release = resolve; });
  const sent = [];
  const { queue } = setup({ save: (id, patch) => { sent.push({ id, patch }); return blocked; } });
  queue.queue("a", { title: "First" });
  queue.flush("a");
  queue.queue("a", { body: "Keep for Trash" });
  const settled = queue.pause("a");
  queue.flushAll();
  release();
  await settled;
  assert.equal(sent.length, 1);
  assert.equal(queue.isPending("a"), true);
  queue.cancel("a");
  queue.resume("a");
  assert.equal(queue.isBusy(), false);
});

test("cancelAll clears everything without sending", () => {
  const { clock, saved, queue } = setup();

  queue.queue("a", { title: "A" });
  queue.queue("b", { title: "B" });
  queue.cancelAll();

  assert.deepEqual(queue.pendingIds(), []);
  clock.runAll();
  assert.deepEqual(saved, []);
});


test("offline sends wait for reconnect and existing conflicts stay blocked", () => {
  let online = false;
  const { queue, clock, saved } = setup({ canSend: () => online });
  const conflict = { ok: false, conflict: true, current: { revision: 1 } };
  queue.block("conflict", { body: "Conflicting text" }, conflict);
  queue.queue("offline", { body: "Offline text" });
  clock.runAll();
  queue.flushAll();
  assert.deepEqual(saved, []);
  assert.equal(queue.isPending("offline"), true);

  online = true;
  queue.reconnect();
  assert.deepEqual(saved, [{ id: "offline", patch: { body: "Offline text" } }]);
  assert.equal(queue.failure("conflict").reason, conflict);
});
