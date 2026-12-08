import { Extension, type JSONContent } from "@tiptap/core";
import { isAllowedUri } from "@tiptap/extension-link";
import { generateHTML, generateJSON } from "@tiptap/html/server";
import { createNoteContentExtensions } from "./note-markdown.ts";
import { createNoteMarkdownManager } from "./note-portability.ts";
import { cleanNoteTitle } from "./note-validation.ts";

function countChecklistItems(node: JSONContent): number {
  return Number(node.type === "taskItem") + (node.content ?? []).reduce((count, item) => count + countChecklistItems(item), 0);
}

export function parseMarkdownImport(filename: string, markdown: string) {
  const extensions = createNoteContentExtensions();
  const warnings = new Set<string>();
  const manager = createNoteMarkdownManager([
    ...extensions,
    Extension.create({
      name: "importTable",
      markdownTokenName: "table",
      parseMarkdown(token, helpers) {
        warnings.add("Tables are imported as text in code blocks.");
        return helpers.createNode("codeBlock", {}, [helpers.createTextNode((token.raw ?? "").trimEnd())]);
      },
    }),
    Extension.create({
      name: "importImage",
      markdownTokenName: "image",
      parseMarkdown(token, helpers) {
        warnings.add("Images are imported as links. Unsupported URLs are kept as text.");
        const href = String(token.href ?? "");
        const label = token.text || href || "Image";
        if (href && isAllowedUri(href)) {
          return helpers.createTextNode(label, [{ type: "link", attrs: { href, title: token.title } }]);
        }
        return helpers.createTextNode(href && href !== label ? `${label} (${href})` : label);
      },
    }),
    Extension.create({
      name: "importHtmlBlock",
      markdownTokenName: "html",
      parseMarkdown(token, helpers) {
        if (!token.block) return [];
        warnings.add("HTML blocks are imported as text in code blocks.");
        return helpers.createNode("codeBlock", {}, [helpers.createTextNode((token.raw ?? "").trimEnd())]);
      },
    }),
  ]);
  let input = markdown.replace(/^\uFEFF/, "").replaceAll("\r\n", "\n").replaceAll("\0", "");
  input = input.replace(/^---[ \t]*\n(?:[\s\S]*?\n)?(?:---|\.\.\.)[ \t]*(?:\n|$)/, () => {
    warnings.add("YAML front matter is removed.");
    return "";
  });
  // Use the editor's schema and HTML rules. The HTML renderer escapes literal
  // markup and applies the same link validation used by the editor.
  const parsed = manager.parse(input);
  const document: JSONContent = generateJSON(generateHTML(parsed, extensions), extensions);
  const content = document.content ?? [];
  const first = content[0];
  const hasTitle = first?.type === "heading" && first.attrs?.level === 1;
  const heading = hasTitle ? (first.content ?? []).map((node) => node.text ?? "").join("") : "";
  const title = cleanNoteTitle((heading.trim() || filename.replace(/\.md$/i, "")).replaceAll("\0", ""));
  if (hasTitle) content.shift();
  const body = manager.serialize(document).trimEnd();
  if (!body) warnings.add("This file has no content Outline can import.");
  return { title, body, checklistItems: countChecklistItems(document), warnings: [...warnings] };
}
