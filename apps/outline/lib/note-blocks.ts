import type { MarkdownToken } from "@tiptap/core";
import { noteMarkdownManager } from "./note-markdown.ts";

type SourceLine = { text: string; start: number };
type BlockKind = "heading" | "paragraph" | "list_item" | "task_item" | "code" | "quote";
type Block = { kind: BlockKind; start: number; end: number; headingPath: string[]; checkbox?: number; checked?: boolean };
type Heading = Block & { kind: "heading"; level: number; sectionEnd: number };

function sourceLines(body: string): SourceLine[] {
  return Array.from(body.matchAll(/[^\r\n]*(?:\r\n?|\n|$)/g), (match) => {
    // Match indices include the original newline width, even though Marked uses LF.
    const [raw] = match;
    const start = match.index;
    return { text: raw.replace(/(?:\r\n?|\n)$/, ""), start };
  });
}

function range(lines: SourceLine[]) {
  const first = lines[0];
  const last = lines.findLast((line) => line.text.trim()) ?? lines.at(-1)!;
  return { start: first.start, end: last.start + last.text.length };
}

/** Locate block tokens in order. Container lexers remove indentation from raw text. */
function* locateTokens(tokens: MarkdownToken[], lines: SourceLine[]) {
  let offset = 0;
  for (const token of tokens) {
    if (!token.raw?.trim() || token.type === "checkbox") continue;
    const raw = token.raw.trimEnd().split("\n");
    while (raw[0]?.trim() === "") raw.shift();
    const text = raw.map((line) => line.trim());
    for (let first = offset; first + text.length <= lines.length; first += 1) {
      if (text.every((line, index) => line === lines[first + index].text.trim())) {
        offset = first + text.length;
        yield { token, lines: lines.slice(first, offset) };
        break;
      }
    }
  }
}

const listMarker = /^[ \t]*(?:[-+*]|[\w]+[.)])[ \t]+/;
const checkboxMarker = /^\[([ xX])\](?:[ \t]|$)/;
const indentation = (line: string) => line.length - line.trimStart().length;

function listItem(lines: SourceLine[], headingPath: string[], checked?: boolean): Block {
  const marker = listMarker.exec(lines[0].text);
  const checkbox = marker && checkboxMarker.exec(lines[0].text.slice(marker[0].length));
  const span = { ...range(lines), headingPath };
  if (checked === undefined || !marker || !checkbox || checked !== (checkbox[1].toLowerCase() === "x")) {
    return { kind: "list_item", ...span };
  }
  return { kind: "task_item", ...span, checked, checkbox: span.start + marker[0].length + 1 };
}

function addListBlocks(token: MarkdownToken, lines: SourceLine[], path: string[], blocks: Block[]) {
  const items = (token.items ?? []) as MarkdownToken[];
  if (token.type === "taskList") {
    // Tiptap's task tokenizer exposes the list's raw text but leaves item.raw empty.
    // Its item ends at the next nonblank line at or above the item's indentation.
    let index = 0;
    for (const item of items) {
      while (lines[index] && !lines[index].text.trim()) index += 1;
      const start = index++;
      if (!lines[start]) break;
      const indent = indentation(lines[start].text);
      while (lines[index] && (!lines[index].text.trim() || indentation(lines[index].text) > indent)) index += 1;
      const itemLines = lines.slice(start, index);
      blocks.push(listItem(itemLines, path, item.checked));
      const mainLines = (item.text ?? "").split("\n").length;
      addNestedBlocks(item.nestedTokens ?? [], itemLines.slice(mainLines), path, blocks);
    }
    return;
  }

  for (const { token: item, lines: itemLines } of locateTokens(items, lines)) {
    const marker = listMarker.exec(itemLines[0].text)?.[0] ?? "";
    const content = itemLines[0].text.slice(marker.length);
    // Marked flags ordered checkboxes too. The editor treats them as ordinary list items.
    const checked = /^\s*[-+*]/.test(marker) && item.task ? item.checked : undefined;
    blocks.push(listItem(itemLines, path, checked));
    const checkbox = checked === undefined ? "" : checkboxMarker.exec(content)?.[0] ?? "";
    const prefix = marker.length + checkbox.length;
    const first = { ...itemLines[0], text: itemLines[0].text.slice(prefix), start: itemLines[0].start + prefix };
    addNestedBlocks(item.tokens ?? [], [first, ...itemLines.slice(1)], path, blocks);
  }
}

function quoteLines(lines: SourceLine[]) {
  return lines.map(({ text, start }) => {
    const prefix = /^ {0,3}>[ \t]?/.exec(text)?.[0].length ?? 0;
    return { text: text.slice(prefix), start: start + prefix };
  });
}

function addNestedBlocks(tokens: MarkdownToken[], lines: SourceLine[], path: string[], blocks: Block[]) {
  for (const entry of locateTokens(tokens, lines)) {
    if (entry.token.type === "taskList" || entry.token.type === "list") {
      addListBlocks(entry.token, entry.lines, path, blocks);
    } else if (entry.token.type === "blockquote") {
      addNestedBlocks(entry.token.tokens ?? [], quoteLines(entry.lines), path, blocks);
    }
  }
}

export function parseNoteBlocks(body: string) {
  const blocks: Block[] = [];
  const headings: Heading[] = [];
  const parents: Heading[] = [];
  const tokens = noteMarkdownManager().instance.lexer(body) as MarkdownToken[];
  for (const { token, lines } of locateTokens(tokens, sourceLines(body))) {
    const span = range(lines);
    if (token.type === "heading") {
      const level = token.depth ?? 1;
      while (parents.length && parents.at(-1)!.level >= level) parents.pop()!.sectionEnd = span.start;
      const headingPath = [...(parents.at(-1)?.headingPath ?? []), token.text ?? ""];
      const heading: Heading = { kind: "heading", ...span, headingPath, level, sectionEnd: body.length };
      parents.push(heading);
      headings.push(heading);
      blocks.push(heading);
      continue;
    }

    const headingPath = parents.at(-1)?.headingPath ?? [];
    switch (token.type) {
      case "space":
      case "def":
        break;
      case "taskList":
      case "list":
        addListBlocks(token, lines, headingPath, blocks);
        break;
      case "blockquote":
        blocks.push({ kind: "quote", ...span, headingPath });
        addNestedBlocks(token.tokens ?? [], quoteLines(lines), headingPath, blocks);
        break;
      default:
        blocks.push({ kind: token.type === "code" ? "code" : "paragraph", ...span, headingPath });
    }
  }
  return { blocks, headings };
}

export function insertMarkdown(body: string, offset: number, markdown: string) {
  const before = body.slice(0, offset);
  const newline = body.match(/\r\n?|\n/)?.[0] ?? "\n";
  const trailingLines = before.match(/(?:\r\n?|\n)(?:[ \t]*(?:\r\n?|\n))*[ \t]*$/)?.[0] ?? "";
  const start = offset - trailingLines.length;
  const prefix = body.slice(0, start);
  const suffix = body.slice(start);
  const first = prefix ? prefix + newline.repeat(2) : prefix;
  const separator = !suffix.trim() || /^(?:\r\n?|\n)[ \t]*(?:\r\n?|\n)/.test(suffix)
    ? ""
    : /^(?:\r\n?|\n)/.test(suffix) ? newline : newline.repeat(2);
  const result = first + markdown + separator + suffix;
  const tokens = noteMarkdownManager().instance.lexer(result) as MarkdownToken[];
  for (const { token, lines } of locateTokens(tokens, sourceLines(result))) {
    if (token.type !== "code" && token.type !== "html") continue;
    const span = range(lines);
    if ((span.start < first.length && span.end > first.length)
      || (span.start < first.length + markdown.length && span.end > first.length + markdown.length + separator.length)) {
      return null;
    }
  }
  return result;
}

export function setTaskChecked(body: string, checkbox: number, checked: boolean) {
  return body.slice(0, checkbox) + (checked ? "x" : " ") + body.slice(checkbox + 1);
}
