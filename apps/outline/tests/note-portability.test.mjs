import assert from "node:assert/strict";
import test from "node:test";
import { parseMarkdownImport } from "../lib/markdown-import.ts";
import { createNoteMarkdownManager, formatNoteMarkdown, noteToOpml } from "../lib/note-portability.ts";

const body = [
  "## Plan",
  "- Parent\n  - [x] Done\n    - [ ] Follow up",
  "[Read](https://example.test/?x=1&y=2)",
  "```js\n  example();\n```",
].join("\n\n");

test("Markdown downloads add a plain-text H1 and preserve the clipboard body", () => {
  const title = "A *draft* & <notes> #";
  assert.equal(formatNoteMarkdown(title, body + "\n"), title + "\n\n" + body);
  const markdown = formatNoteMarkdown(title, body, true);
  assert.match(markdown, /^# /);
  assert.deepEqual(parseMarkdownImport("other.md", markdown), { title, body, checklistItems: 2 });
});

test("Markdown import uses the filename without an H1 and sanitizes markup and links", () => {
  const note = parseMarkdownImport("Example.MD", [
    "## A subheading",
    "<img src=x onerror=alert(1)>",
    "[unsafe](javascript:alert(1)) [safe](https://example.test)",
    "```html\n<script>example()</script>\n```",
  ].join("\n\n"));
  assert.equal(note.title, "Example");
  assert.match(note.body, /^## A subheading/);
  assert.match(note.body, /&lt;img/);
  assert.doesNotMatch(note.body, /javascript:/);
  assert.match(note.body, /\[safe\]\(https:\/\/example\.test\)/);
  assert.match(note.body, /```html\n<script>example\(\)<\/script>\n```/);
});

test("OPML represents nested lists, checklist state, headings, links, and code", () => {
  const xml = noteToOpml('A & "B" <C>', createNoteMarkdownManager().parse(body));
  assert.match(xml, /<opml version="2.0">/);
  assert.match(xml, /<title>A &amp; &quot;B&quot; &lt;C&gt;<\/title>/);
  assert.match(xml, /<outline text="## Plan"\/>/);
  assert.match(xml, /<outline text="Parent"><outline text="Done" _complete="true"><outline text="Follow up" _complete="false"\/><\/outline><\/outline>/);
  assert.ok(xml.includes('<outline text="[Read](https://example.test/?x=1&amp;y=2)"/>'));
  assert.ok(xml.includes('<outline text="```js&#10;  example();&#10;```"/>'));
});
