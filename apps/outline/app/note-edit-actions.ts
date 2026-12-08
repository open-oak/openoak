"use server";

import { unstable_rethrow } from "next/navigation";
import { usesSharedAuth } from "@/lib/auth-mode";
import { centralPrisma } from "@/lib/central-prisma";
import { OutlineMcpError } from "@/lib/mcp-note-common";
import { listNoteEdits, readNoteEditSnapshot, undoWebNoteEdit } from "@/lib/note-edit-receipts";
import { lockNoteOrder } from "@/lib/note-order";
import { createOwnedNote } from "@/lib/note-create";
import { ensureNotesProfile, serializeNote } from "@/lib/notes-data";
import { prisma } from "@/lib/prisma";
import type { ActionResult, NoteItem } from "@/lib/types";
import { MAX_NOTE_TITLE_LENGTH } from "@/lib/note-validation";

type Activity = Awaited<ReturnType<typeof listNoteEdits>>;
type NamedActivity = Omit<Activity, "items"> & {
  items: Array<Activity["items"][number] & { connectionName: string }>;
};

async function accountClientNames(ids: string[]) {
  if (!usesSharedAuth || ids.length === 0) return new Map<string, string | null>();
  try {
    const clients = await centralPrisma.oauthClient.findMany({
      where: { clientId: { in: ids } },
      select: { clientId: true, name: true },
    });
    return new Map(clients.map(({ clientId, name }) => [clientId, name]));
  } catch {
    // Older Account installations may not have OAuth client data.
    return new Map<string, string | null>();
  }
}

function activityError(error: unknown, fallback: string) {
  unstable_rethrow(error);
  if (error instanceof OutlineMcpError) return { ok: false, error: error.message, code: error.code } as const;
  return { ok: false, error: fallback } as const;
}

export async function loadNoteEdits(id: string, cursor?: string): Promise<ActionResult<NamedActivity>> {
  if (typeof id !== "string" || !id || (cursor !== undefined && typeof cursor !== "string")) {
    return { ok: false, error: "Note not found." };
  }
  try {
    const { profile } = await ensureNotesProfile();
    const page = await listNoteEdits(profile.id, { id, cursor });
    const clientIds = [...new Set(page.items.filter((item) => item.source === "mcp").map((item) => item.clientId))];
    const names = await accountClientNames(clientIds);
    return {
      ok: true,
      data: {
        ...page,
        items: page.items.map((item) => ({
          ...item,
          connectionName: item.source === "web" ? "OpenOutline" : names.get(item.clientId)?.trim() || item.clientId,
        })),
      },
    };
  } catch (error) {
    return activityError(error, "Could not load AI edits.");
  }
}

export async function undoNoteEdit(receiptId: string): Promise<ActionResult<NoteItem> | { ok: false; stale: true; error: string }> {
  if (typeof receiptId !== "string" || !receiptId) return { ok: false, error: "Edit not found." };
  try {
    const { profile } = await ensureNotesProfile();
    const note = await undoWebNoteEdit(profile.id, receiptId);
    return { ok: true, data: serializeNote(note) };
  } catch (error) {
    const failure = activityError(error, "Could not undo the edit.");
    return "code" in failure && failure.code === "conflict" ? { ...failure, stale: true } : failure;
  }
}

export async function copyEarlierNoteVersion(receiptId: string): Promise<ActionResult<NoteItem>> {
  if (typeof receiptId !== "string" || !receiptId) return { ok: false, error: "Edit not found." };
  try {
    const { profile } = await ensureNotesProfile();
    const copy = await prisma.$transaction(async (tx) => {
      await lockNoteOrder(tx, profile.id);
      const edit = await readNoteEditSnapshot(tx, profile.id, receiptId);
      const note = await tx.note.findFirst({
        where: { id: edit.noteId, ownerId: profile.id },
        select: { title: true, color: true, folderId: true },
      });
      if (!note) throw new OutlineMcpError("not_found", "Note not found.");
      const suffix = " (earlier version)";
      return createOwnedNote(tx, profile.id, {
        ...note,
        title: note.title.slice(0, MAX_NOTE_TITLE_LENGTH - suffix.length) + suffix,
        body: edit.previousBody,
      });
    }, { isolationLevel: "ReadCommitted" });
    return { ok: true, data: serializeNote(copy) };
  } catch (error) {
    return activityError(error, "Could not open the earlier version as a copy.");
  }
}
