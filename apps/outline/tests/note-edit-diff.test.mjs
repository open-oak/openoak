import assert from "node:assert/strict";
import test from "node:test";
import { MAX_PREVIEW_DIFF_BYTES, noteEditDiff } from "../lib/note-edit-diff.ts";

test("diff reports changed lines, correct ranges, and missing final newline", () => {
  assert.deepEqual(noteEditDiff("", "Added"), {
    diff: "--- before.md\n+++ after.md\n@@ -0,0 +1,1 @@\n+Added\n\\ No newline at end of file\n",
    truncated: false,
  });
  assert.equal(noteEditDiff("# Tasks\r\n\r\n- [ ] Ship\r\n", "# Tasks\r\n\r\n- [x] Ship\r\n").diff,
    "--- before.md\n+++ after.md\n@@ -1,3 +1,3 @@\n # Tasks\r\n \r\n-- [ ] Ship\r\n+- [x] Ship\r\n");
  assert.deepEqual(noteEditDiff("Same", "Same"), { diff: "", truncated: false });
});

test("diff caps UTF-8 bytes and flags omitted lines", () => {
  const change = noteEditDiff("Start\n", "Start\n" + "New 📌\n".repeat(4_000));
  assert.equal(change.truncated, true);
  assert.match(change.diff, /\+New 📌\n$/);
  assert.ok(Buffer.byteLength(change.diff) <= MAX_PREVIEW_DIFF_BYTES);
  const longLine = noteEditDiff("", "📌".repeat(10_000));
  assert.equal(longLine.truncated, true);
  assert.ok(Buffer.byteLength(longLine.diff) <= MAX_PREVIEW_DIFF_BYTES);
});
