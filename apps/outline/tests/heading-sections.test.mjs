import assert from "node:assert/strict";
import test from "node:test";
import { Editor } from "@tiptap/core";
import { createNoteEditorExtensions } from "../lib/note-markdown.ts";
import { headingSections } from "../lib/heading-sections.ts";

function sectionsFor(content) {
  const editor = new Editor({ extensions: createNoteEditorExtensions(), content, contentType: "markdown" });
  try {
    const { doc } = editor.state;
    return headingSections(doc).map(({ level, text, from, to }) => ({
      level, text, body: doc.textBetween(from, to, "\n"), empty: from === to,
    }));
  } finally {
    editor.destroy();
  }
}

test("sections end at the next heading of the same or higher level", () => {
  assert.deepEqual(sectionsFor("# A\n\nIntro\n\n### B\n\nDeep\n\n## C\n\nMiddle\n\n# D\n\nLast"), [
    { level: 1, text: "A", body: "Intro\nB\nDeep\nC\nMiddle", empty: false },
    { level: 3, text: "B", body: "Deep", empty: false },
    { level: 2, text: "C", body: "Middle", empty: false },
    { level: 1, text: "D", body: "Last", empty: false },
  ]);
});

test("code fences do not start or end sections", () => {
  assert.deepEqual(sectionsFor("## A\n\n```md\n# code\n```\n\nTail"), [
    { level: 2, text: "A", body: "# code\nTail", empty: false },
  ]);
});

test("adjacent headings and a final heading can have empty sections", () => {
  assert.deepEqual(sectionsFor("###### A\n\n###### B"), [
    { level: 6, text: "A", body: "", empty: true },
    { level: 6, text: "B", body: "", empty: true },
  ]);
});

test("headings inside quotes end within the quote", () => {
  assert.deepEqual(sectionsFor("> ## Quote\n>\n> Inside\n\nOutside"), [
    { level: 2, text: "Quote", body: "Inside", empty: false },
  ]);
});
