import assert from "node:assert/strict";
import test from "node:test";
import { noteSearchSnippet } from "../lib/note-snippet.ts";

const filler = "Other words. ".repeat(45);
const verifyMatch = (body, query, expected) => {
  const { text, match } = noteSearchSnippet(body, query);
  assert.ok(text.length <= 240);
  assert.ok(match);
  if (text.startsWith("…")) assert.ok(match.start <= 25);
  assert.equal(text.slice(match.start, match.end), expected);
  return text;
};

test("a match at the start keeps the following context", () => {
  assert.match(verifyMatch("Start " + filler, "start", "Start"), /^Start Other words.*…$/);
});

test("a match in the middle keeps context on both sides and uses the first match", () => {
  const text = verifyMatch(filler + "before find me after " + filler + "find me", "find me", "find me");
  assert.match(text, /^….*before find me after .*…$/);
});

test("a match at the end keeps the preceding context", () => {
  assert.match(verifyMatch("This body fits within the limit. ".repeat(4) + "last", "last", "last"), /^….*last$/);
  assert.match(verifyMatch(filler + "last", "last", "last"), /^….*Other words\. last$/);
});

test("formatting and link destinations are omitted from visible snippets", () => {
  const body = "Context **Focus** [link label](https://example.test/hidden) after.";
  assert.equal(verifyMatch(body, "focus", "Focus"), "Context Focus link label after.");
  assert.equal(verifyMatch(body, "focus link", "Focus link"), "Context Focus link label after.");
});

test("multibyte text retains the correct offsets and intact characters", () => {
  const body = "🙂".repeat(150) + " Café 東京 " + "🙂".repeat(150);
  const text = verifyMatch(body, "CAFÉ 東京", "Café 東京");
  assert.equal(text, text.toWellFormed());
  verifyMatch("🙂".repeat(150) + "last🙂", "last🙂", "last🙂");
});

test("a match in a link destination falls back to the start with no highlight", () => {
  assert.deepEqual(noteSearchSnippet("[Visible label](https://example.test/hidden)", "hidden"), {
    text: "Visible label",
    match: null,
  });
});

test("regular expression metacharacters are literal", () => {
  verifyMatch("Search for `[a.b]` here", "[a.b]", "[a.b]");
});
