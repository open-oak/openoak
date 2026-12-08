export const MAX_PREVIEW_DIFF_BYTES = 16_384;

function lines(markdown: string) {
  return markdown.match(/[^\n]*\n|[^\n]+$/g) ?? [];
}

/** The small edit tools change one contiguous region, so one hunk suffices. */
export function noteEditDiff(before: string, after: string) {
  if (before === after) return { diff: "", truncated: false };
  const oldLines = lines(before);
  const newLines = lines(after);
  let start = 0;
  let oldEnd = oldLines.length;
  let newEnd = newLines.length;
  while (start < oldEnd && start < newEnd && oldLines[start] === newLines[start]) start++;
  while (oldEnd > start && newEnd > start && oldLines[oldEnd - 1] === newLines[newEnd - 1]) {
    oldEnd--;
    newEnd--;
  }

  const contextStart = Math.max(0, start - 3);
  const trailingContext = Math.min(3, oldLines.length - oldEnd);
  const range = (end: number) => {
    const count = end + trailingContext - contextStart;
    return `${contextStart + (count ? 1 : 0)},${count}`;
  };
  const parts = [`--- before.md\n+++ after.md\n@@ -${range(oldEnd)} +${range(newEnd)} @@\n`];
  let bytes = Buffer.byteLength(parts[0]);
  for (const [prefix, group] of [
    [" ", oldLines.slice(contextStart, start)],
    ["-", oldLines.slice(start, oldEnd)],
    ["+", newLines.slice(start, newEnd)],
    [" ", oldLines.slice(oldEnd, oldEnd + trailingContext)],
  ] as const) {
    for (const line of group) {
      const entry = prefix + line + (line.endsWith("\n") ? "" : "\n\\ No newline at end of file\n");
      bytes += Buffer.byteLength(entry);
      if (bytes > MAX_PREVIEW_DIFF_BYTES) return { diff: parts.join(""), truncated: true };
      parts.push(entry);
    }
  }
  return { diff: parts.join(""), truncated: false };
}
