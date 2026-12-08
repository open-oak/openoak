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
  assert.deepEqual(parseMarkdownImport("other.md", markdown), { title, body, checklistItems: 2, warnings: [] });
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
  assert.match(note.body, /```\n<img src=x onerror=alert\(1\)>\n```/);
  assert.deepEqual(note.warnings, ["HTML blocks are imported as text in code blocks."]);
  assert.doesNotMatch(note.body, /javascript:/);
  assert.match(note.body, /\[safe\]\(https:\/\/example\.test\)/);
  assert.match(note.body, /```html\n<script>example\(\)<\/script>\n```/);
});

test("Markdown import preserves backtick runs inside fenced code", () => {
  const code = "~~~~~~ts\nconst value = 1;\n```\n`````\n~~~~~\n~~~~~~";
  const manager = createNoteMarkdownManager();
  const document = manager.parse(code);
  const serialized = manager.serialize(document);
  assert.match(serialized, /^`{6}ts\n/);
  const imported = parseMarkdownImport("fence.md", formatNoteMarkdown("Fence", serialized, true));
  assert.deepEqual(manager.parse(imported.body), document);
  assert.deepEqual(imported.warnings, []);
});

test("Markdown import warns about source conversions and preserves the result on reimport", () => {
  const table = "| Key | Value |\n| --- | --- |\n| A | B |";
  const html = "<details>\n<summary>Example</summary>\n</details>";
  const note = parseMarkdownImport("source.md", [
    "---\ntags: [test]\n---",
    "# Imported",
    table,
    '![A diagram](https://example.test/diagram.png "Diagram")',
    html,
  ].join("\n\n"));
  assert.equal(note.title, "Imported");
  assert.ok(note.body.includes("```\n" + table + "\n```"));
  assert.ok(note.body.includes('[A diagram](https://example.test/diagram.png "Diagram")'));
  assert.ok(note.body.includes("```\n" + html + "\n```"));
  assert.doesNotMatch(note.body, /tags:/);
  assert.deepEqual(note.warnings, [
    "YAML front matter is removed.",
    "Tables are imported as text in code blocks.",
    "Images are imported as links. Unsupported URLs are kept as text.",
    "HTML blocks are imported as text in code blocks.",
  ]);
  assert.equal(parseMarkdownImport("table.md", table).body, "```\n" + table + "\n```");
  const importedAgain = parseMarkdownImport("download.md", formatNoteMarkdown(note.title, note.body, true));
  assert.deepEqual(importedAgain, { ...note, warnings: [] });
});

test("Markdown import warns about title-only or empty documents", () => {
  for (const source of ["", "  \n", "# Title", "---\ntags: []\n---"]) {
    const note = parseMarkdownImport("empty.md", source);
    assert.equal(note.body, "");
    assert.ok(note.warnings.includes("This file has no content Outline can import."));
  }
});

test("A downloaded body at the stored limit survives UTF-8 and title overhead", () => {
  const body = "日".repeat(80_000);
  const download = formatNoteMarkdown("*".repeat(160), body, true);
  assert.ok(Buffer.byteLength(download) > 80_000);
  assert.equal(parseMarkdownImport("max.md", download).body, body);
});

test("A long backtick run uses a compact tilde fence at the stored limit", () => {
  const source = "~~~\n" + "`".repeat(79_992) + "\n~~~";
  assert.equal(source.length, 80_000);
  const manager = createNoteMarkdownManager();
  const body = manager.serialize(manager.parse(source));
  assert.equal(body, source);
  assert.equal(parseMarkdownImport("code.md", formatNoteMarkdown("Code", body, true)).body, source);
});

test("A language that starts with a tilde stays separate from the fence", () => {
  const manager = createNoteMarkdownManager();
  const document = manager.parse("````~lang\n```\n````");
  const body = manager.serialize(document);
  assert.match(body, /^~~~ ~lang\n/);
  assert.deepEqual(manager.parse(parseMarkdownImport("lang.md", body).body), document);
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
