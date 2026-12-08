import type { Extensions, JSONContent } from "@tiptap/core";
import { MarkdownManager } from "@tiptap/markdown";
import { createNoteContentExtensions } from "./note-markdown.ts";

export function createNoteMarkdownManager(extensions: Extensions = createNoteContentExtensions()) {
  return new MarkdownManager({
    extensions,
    indentation: { style: "space", size: 2 },
    markedOptions: { gfm: true, breaks: false },
  });
}

export function formatNoteMarkdown(title: string, body: string, heading = false) {
  // Escape Markdown punctuation so a downloaded title comes back as plain text.
  const label = heading ? "# " + title.replace(/[\r\n]+/g, " ").replace(/[!-/:-@\[-`{-~]/gu, "\\$&") : title;
  return [label, body.trimEnd()].filter(Boolean).join("\n\n");
}

function escapeXml(text: string) {
  return text.replace(/[^\u0009\u000a\u000d\u0020-\ud7ff\ue000-\ufffd\u{10000}-\u{10ffff}]/gu, "")
    .replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;")
    .replaceAll("\n", "&#10;").replaceAll("\r", "&#13;").replaceAll("\t", "&#9;");
}

function outline(text: string, children = "", attributes = "") {
  const opening = `<outline text="${escapeXml(text)}"${attributes}`;
  return children ? `${opening}>${children}</outline>` : `${opening}/>`;
}

const listTypes = new Set(["bulletList", "orderedList", "taskList"]);

export function noteToOpml(title: string, document: JSONContent) {
  const manager = createNoteMarkdownManager();

  function render(node: JSONContent): string {
    const children = node.content ?? [];
    if (listTypes.has(node.type ?? "")) return children.map(render).join("");
    if (node.type === "listItem" || node.type === "taskItem") {
      const blocks = children.filter((child) => !listTypes.has(child.type ?? ""));
      const nested = children.filter((child) => listTypes.has(child.type ?? ""));
      const state = node.type === "taskItem" ? ` _complete="${Boolean(node.attrs?.checked)}"` : "";
      return outline(manager.serialize({ type: "doc", content: blocks }).trim(), nested.map(render).join(""), state);
    }
    const text = manager.serialize({ type: "doc", content: [node] }).trim();
    return text ? outline(text) : "";
  }

  return `<?xml version="1.0" encoding="UTF-8"?>\n<opml version="2.0"><head><title>${escapeXml(title)}</title></head><body>${outline(title, (document.content ?? []).map(render).join(""))}</body></opml>\n`;
}

export function noteDownloadFilename(title: string, format: "md" | "opml") {
  const stem = title.replace(/[<>:"/\\|?*\p{Cc}]/gu, "-").replace(/^[. ]+|[. ]+$/g, "");
  return `${Array.from(stem).slice(0, 60).join("") || "note"}.${format}`;
}
