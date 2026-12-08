import { plainTextFromStoredNoteBody } from "./note-markdown.ts";

export type NoteSnippet = {
  text: string;
  match: { start: number; end: number } | null;
};

export function noteSearchSnippet(body: string, query: string): NoteSnippet {
  const text = plainTextFromStoredNoteBody(body).trim().replace(/\s+/g, " ");
  const needle = query.trim().replace(/\s+/g, " ");
  const escaped = needle.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const hit = needle ? new RegExp(escaped, "iu").exec(text) : null;

  // Keep the hit near the left edge so it stays visible in a narrow sidebar.
  let start = Math.max(0, (hit?.index ?? 0) - 24);
  let end = Math.min(text.length, start + (start ? 239 : 240));
  if (end < text.length) end--;
  // Keep UTF-16 offsets suitable for String.slice without cutting a surrogate pair.
  if (/[\uDC00-\uDFFF]/.test(text[start])) start++;
  if (/[\uDC00-\uDFFF]/.test(text[end] ?? "")) end--;
  const prefix = start ? "…" : "";
  return {
    text: prefix + text.slice(start, end) + (end < text.length ? "…" : ""),
    match: hit ? {
      start: prefix.length + hit.index - start,
      end: prefix.length + hit.index + hit[0].length - start,
    } : null,
  };
}
