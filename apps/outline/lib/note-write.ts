import type { Prisma } from "../generated/prisma/client";
import { RICH_TEXT_PREFIX } from "./note-markdown";
import { storedNoteBodyToMarkdown } from "./note-markdown-server";
import { NoteBodyLimitError, checkNoteBody } from "./note-validation";
import { lockNoteOrder } from "./note-order";
import { replaceNoteLinks } from "./note-links";
import type { NoteConflict } from "./types";

export type NoteVersion = { revision: number; updatedAt?: Date } | { revision?: undefined; updatedAt: Date };
export type NoteChanges = { title?: string; body?: string; color?: string; folderId?: string | null };

const folder = { select: { id: true, name: true } } as const;

export async function prepareNoteBody(body: string) {
  checkNoteBody(body);
  return checkNoteBody(await storedNoteBodyToMarkdown(body));
}

export function nextNoteTimestamp(previous: Date) {
  return new Date(Math.max(Date.now(), previous.getTime() + 1));
}

function conflict(note: { revision: number; title: string; body: string; updatedAt: Date }): NoteConflict {
  const { revision, title, body, updatedAt } = note;
  return { ok: false, conflict: true, current: { revision, title, body, updatedAt: updatedAt.toISOString() } };
}

/** Use the same row lock and revision check for edits and Trash snapshots. */
export async function writeNote(
  tx: Prisma.TransactionClient,
  input: {
    ownerId: string;
    id: string;
    expected: NoteVersion;
    changes?: NoteChanges;
    editBody?: (body: string) => Promise<string>;
    trash?: boolean;
    migrateLegacyBody?: boolean;
  },
) {
  const { id, ownerId, expected, trash, migrateLegacyBody } = input;
  if (trash) await lockNoteOrder(tx, ownerId);
  const where = { id, ownerId };
  const existing = await tx.note.findFirst({ where });
  if (!existing) return { ok: false, missing: true } as const;
  if ((expected.revision !== undefined && expected.revision !== existing.revision)
    || (expected.updatedAt && expected.updatedAt.getTime() !== existing.updatedAt.getTime())) {
    return conflict(existing);
  }

  const changes = { ...input.changes };
  if (input.editBody) changes.body = await input.editBody(existing.body);
  const unchangedBody = input.editBody !== undefined && changes.body === existing.body;
  if (unchangedBody) delete changes.body;
  if (changes.body === undefined && migrateLegacyBody && existing.body.startsWith(RICH_TEXT_PREFIX)) {
    try {
      changes.body = await prepareNoteBody(existing.body);
    } catch (error) {
      // Keep the original legacy text if conversion would exceed the limit.
      if (!(error instanceof NoteBodyLimitError)) throw error;
    }
  }

  const [committed] = await tx.note.updateManyAndReturn({
    where: { ...where, revision: existing.revision, ...(expected.updatedAt && { updatedAt: expected.updatedAt }) },
    // A no-op still takes the guarded row lock for its receipt, with no version change.
    data: {
      ...changes,
      revision: { increment: unchangedBody ? 0 : 1 },
      updatedAt: unchangedBody ? existing.updatedAt : nextNoteTimestamp(existing.updatedAt),
    },
  });
  if (!committed) {
    const current = await tx.note.findFirst({ where });
    return current ? conflict(current) : { ok: false, missing: true } as const;
  }

  if (trash) {
    const { id: noteId, ...snapshot } = committed;
    await tx.noteTrash.create({ data: { ...snapshot, noteId } });
    await tx.note.delete({ where });
  } else {
    await replaceNoteLinks(tx, committed);
  }
  const noteFolder = committed.folderId
    ? await tx.folder.findUnique({ where: { id: committed.folderId }, select: folder.select })
    : null;
  return { ok: true, note: { ...committed, folder: noteFolder } } as const;
}
