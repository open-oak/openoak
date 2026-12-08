import assert from "node:assert/strict";
import test from "node:test";
import { NOTE_RANK_STEP, rankBetween, rebalanceRankStep } from "../lib/note-ranks.ts";

test("ranks fit between neighbours and extend either end", () => {
  assert.equal(rankBetween(null, null), 0);
  assert.equal(rankBetween(null, 0), -NOTE_RANK_STEP);
  assert.equal(rankBetween(0, null), NOTE_RANK_STEP);
  assert.equal(rankBetween(-1024, 1024), 0);
  assert.equal(rankBetween(1000, 1003), 1001);
});

test("ties, exhausted gaps and integer bounds require a rebalance", () => {
  assert.equal(rankBetween(9, 9), null);
  assert.equal(rankBetween(9, 10), null);
  assert.equal(rankBetween(null, -2_147_483_648), null);
  assert.equal(rankBetween(2_147_483_647, null), null);
  assert.equal(rankBetween(2_147_482_623, null), 2_147_483_647);
  assert.equal(rankBetween(2_147_482_623, null, 2 * NOTE_RANK_STEP), null);
});

test("rebalance restores gaps and reserves room for appends", () => {
  assert.equal(rebalanceRankStep(0), NOTE_RANK_STEP);
  assert.equal(rebalanceRankStep(205), NOTE_RANK_STEP);
  const count = 3_000_000;
  const appendSpace = 20 * NOTE_RANK_STEP;
  const step = rebalanceRankStep(count, appendSpace);
  assert.ok(step > 1 && step < NOTE_RANK_STEP);
  assert.ok((count - 1) * step + appendSpace <= 2_147_483_647);
});
