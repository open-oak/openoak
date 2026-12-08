import assert from "node:assert/strict";
import test from "node:test";
import { parseNoteLinkTargets } from "../lib/note-links.ts";

test("indexes relative and configured absolute Markdown links, with escaped brackets and references", () => {
  const markdown = [
    String.raw`[Plan \[draft\]](/?note=relative) and [Plan [draft]](/?note=relative)`,
    "[An absolute link](https://notes.example.test/?note=absolute)",
    "[Reference][target] and [`Code label`](/?note=code_label)",
    "",
    "[target]: /?note=reference",
  ].join("\n");

  assert.deepEqual([...parseNoteLinkTargets(markdown, "https://notes.example.test/")], ["relative", "absolute", "reference", "code_label"]);
});

test("ignores code, images, other origins and paths, and invalid note URLs", () => {
  const markdown = [
    "```md",
    "[Fenced](/?note=fenced)",
    "```",
    "",
    "    [Indented](/?note=indented)",
    "",
    "`[Inline](/?note=inline)`",
    "![Image](/?note=image)",
    "[Other origin](https://elsewhere.test/?note=foreign)",
    "[Other path](https://notes.example.test/other?note=path)",
    "[Network path](//notes.example.test/?note=network)",
    "[Duplicate](/?note=one&note=two)",
    "[Invalid](/?note=%00)",
    "[Fragment](/?note=id#block)",
  ].join("\n");
  assert.deepEqual([...parseNoteLinkTargets(markdown, "https://notes.example.test")], []);
});
