import { generateJSON } from "@tiptap/html/server";
import {
  RICH_TEXT_PREFIX,
  createNoteContentExtensions,
  noteMarkdownManager,
} from "./note-markdown.ts";

export function storedNoteBodyToMarkdown(body: string) {
  if (!body.startsWith(RICH_TEXT_PREFIX)) return body;

  const document = generateJSON(body.slice(RICH_TEXT_PREFIX.length), createNoteContentExtensions());
  return noteMarkdownManager().serialize(document);
}
