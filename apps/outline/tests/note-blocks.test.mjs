import assert from "node:assert/strict";
import test from "node:test";
import { insertMarkdown, parseNoteBlocks, setTaskChecked } from "../lib/note-blocks.ts";

test("headings preserve source, levels, duplicate paths and section boundaries", () => {
  const body = "Intro\r\n\r\n# First\r\n\r\n**Details**\r\n-----------\r\n\r\n#### Deep\r\n\r\nOne  \r\nline\r\n\r\n# Second\r\n\r\n## **Details**\r\n## **Details**";
  const { headings, blocks } = parseNoteBlocks(body);
  assert.deepEqual(headings.map(({ headingPath, level }) => [headingPath, level]), [
    [["First"], 1],
    [["First", "**Details**"], 2],
    [["First", "**Details**", "Deep"], 4],
    [["Second"], 1],
    [["Second", "**Details**"], 2],
    [["Second", "**Details**"], 2],
  ]);
  assert.equal(headings[1].sectionEnd, body.indexOf("# Second"));
  assert.equal(headings[4].sectionEnd, body.lastIndexOf("##"));
  assert.equal(headings[5].sectionEnd, body.length);
  const paragraph = blocks.find((block) => block.kind === "paragraph" && block.headingPath.length === 3);
  assert.equal(body.slice(paragraph.start, paragraph.end), "One  \r\nline");
  assert.equal(insertMarkdown(body, headings[1].sectionEnd, "Added"), body.replace("# Second", "Added\r\n\r\n# Second"));
});

test("nested, mixed, quoted and checked tasks use source offsets, with code left alone", () => {
  const body = [
    "# Actual", "", "- [ ] Parent", "  - [X] Child", "  ```", "  - [ ] Fake nested",
    "  ```", "  - [ ] Child two", "", "- Plain", "  - [ ] Child three", "- [x] Mixed",
    "", "> - [ ] Quoted", "", "~~~md", "# Fake heading", "- [ ] Fake task", "~~~", "",
  ].join("\r\n");
  const { headings, blocks } = parseNoteBlocks(body);
  assert.deepEqual(headings.map(({ headingPath }) => headingPath), [["Actual"]]);
  const tasks = blocks.filter(({ kind }) => kind === "task_item");
  assert.deepEqual(tasks.map(({ checked, checkbox }) => [checked, body.slice(checkbox, body.indexOf("\r\n", checkbox))]), [
    [false, " ] Parent"],
    [true, "X] Child"],
    [false, " ] Child two"],
    [false, " ] Child three"],
    [true, "x] Mixed"],
    [false, " ] Quoted"],
  ]);
  assert.equal(setTaskChecked(body, tasks[2].checkbox, true), body.replace("[ ] Child two", "[x] Child two"));
  assert.equal(setTaskChecked(body, tasks[1].checkbox, false), body.replace("[X] Child", "[ ] Child"));
  assert.equal(blocks.filter(({ kind }) => kind === "code").length, 1);
});

test("append and section insertion preserve original trailing newlines and hard breaks", () => {
  for (const newline of ["\n", "\r\n", "\r"]) {
    for (const trailing of ["", newline, newline.repeat(3), newline + "  "]) {
      const body = "One  " + newline + "line  " + trailing;
      assert.equal(insertMarkdown(body, body.length, "Added"), "One  " + newline + "line  " + newline.repeat(2) + "Added" + trailing);
    }
  }
  assert.equal(insertMarkdown("", 0, "One\n"), "One\n");
  assert.equal(insertMarkdown("# First\n# Second", 8, "Paragraph"), "# First\n\nParagraph\n\n# Second");
});

test("insertion rejects a fence that would consume the addition or the next section", () => {
  const open = "# First\n\n```\ncode";
  assert.equal(insertMarkdown(open, open.length, "Added"), null);
  const closed = "# First\n\n# Second";
  assert.equal(insertMarkdown(closed, closed.indexOf("# Second"), "```\ncode"), null);
  assert.equal(insertMarkdown(closed, closed.indexOf("# Second"), "```\ncode\n```"), "# First\n\n```\ncode\n```\n\n# Second");
});
