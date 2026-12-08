import type { JSONContent } from "@tiptap/core";
import { MarkdownManager } from "@tiptap/markdown";
import type { Prisma } from "../generated/prisma/client";
import { createNoteContentExtensions } from "./note-markdown.ts";
import { storedNoteBodyToMarkdown } from "./note-markdown-server.ts";
import { noteLinkTarget } from "./note-link-url.ts";

export const NOTE_BACKLINK_LIMIT = 20;

export function parseNoteLinkTargets(markdown: string, publicUrl?: string) {
  const targets = new Set<string>();
  if (!markdown.includes("?")) return targets;
  const manager = new MarkdownManager({
    extensions: createNoteContentExtensions(),
    markedOptions: { gfm: true, breaks: false },
  });

  function visit(node: JSONContent) {
    if (node.type === "codeBlock") return;
    for (const mark of node.marks ?? []) {
      if (mark.type !== "link" || typeof mark.attrs?.href !== "string") continue;
      const id = noteLinkTarget(mark.attrs.href, publicUrl);
      if (id) targets.add(id);
    }
    node.content?.forEach(visit);
  }

  visit(manager.parse(markdown));
  return targets;
}

export async function replaceNoteLinks(tx: Prisma.TransactionClient, note: { ownerId: string; id: string; body: string }) {
  const { ownerId, id: sourceId } = note;
  const markdown = storedNoteBodyToMarkdown(note.body);
  const targetIds = parseNoteLinkTargets(markdown, process.env.OUTLINE_PUBLIC_URL);
  targetIds.delete(sourceId);

  await tx.noteLink.deleteMany({ where: { ownerId, sourceId } });
  if (targetIds.size) {
    await tx.noteLink.createMany({ data: Array.from(targetIds, (targetId) => ({ ownerId, sourceId, targetId })) });
  }
}

/** The caller must first resolve the active target note within this owner's collection. */
export async function findNoteBacklinks(db: Prisma.TransactionClient, ownerId: string, targetId: string) {
  const rows = await db.noteLink.findMany({
    where: { ownerId, targetId },
    orderBy: [{ source: { updatedAt: "desc" } }, { sourceId: "asc" }],
    take: NOTE_BACKLINK_LIMIT,
    select: { source: { select: { id: true, title: true } } },
  });
  return rows.map(({ source }) => source);
}
