import { createHash, randomUUID } from "node:crypto";
import type { Prisma } from "../generated/prisma/client";
import { OutlineMcpError, noteUrl } from "./mcp-note-common";
import { postgresSchemaName } from "./postgres-connection";
import { prisma } from "./prisma";
import { writeNote } from "./note-write";

type ReceiptInput = {
  userId: string;
  clientId: string;
  tool: string;
  input: { operationId: string; id?: string };
};

type ReceiptKey = { ownerId: string; clientId: string; operationId: string };
type NewReceipt = ReceiptKey & { inputHash: string; tool: string; source?: "mcp" | "web" };
const receiptSummary = {
  id: true,
  clientId: true,
  operationId: true,
  inputHash: true,
  noteId: true,
  previousRevision: true,
  revision: true,
  noteUpdatedAt: true,
  noteUrl: true,
  appliedAt: true,
  summary: true,
} satisfies Prisma.NoteEditReceiptSelect;

type ReceiptSummary = Prisma.NoteEditReceiptGetPayload<{ select: typeof receiptSummary }>;
const RECOVERY_SNAPSHOTS_PER_NOTE = 10;

function receiptResult(row: ReceiptSummary, duplicate = false) {
  return {
    id: row.noteId,
    receiptId: row.id,
    clientId: row.clientId,
    operationId: row.operationId,
    previousRevision: row.previousRevision,
    revision: row.revision,
    updatedAt: row.noteUpdatedAt.toISOString(),
    appliedAt: row.appliedAt.toISOString(),
    summary: row.summary,
    url: row.noteUrl,
    status: duplicate ? "duplicate" : row.previousRevision === row.revision ? "no_op" : "applied",
  } as const;
}

async function requireActiveNote(tx: Prisma.TransactionClient, ownerId: string, id: string) {
  if (!await tx.note.findFirst({ where: { ownerId, id }, select: { id: true } })) {
    throw new OutlineMcpError("not_found", "Note not found.");
  }
}

export function withNoteReceipt(
  { userId: ownerId, clientId, tool, input }: ReceiptInput,
  execute: (tx: Prisma.TransactionClient, receipt: NewReceipt) => Promise<ReturnType<typeof receiptResult>>,
) {
  if (!clientId) throw new OutlineMcpError("invalid", "A verified OAuth client ID is required.");
  const key = { ownerId, clientId, operationId: input.operationId };
  const sortedInput = Object.entries(input).filter(([, value]) => value !== undefined).sort(([a], [b]) => a.localeCompare(b));
  const inputHash = createHash("sha256").update(JSON.stringify([tool, sortedInput])).digest("hex");
  const lockKey = JSON.stringify(["outline-receipt", postgresSchemaName(), ownerId, clientId, input.operationId]);

  return prisma.$transaction(async (tx) => {
    // Match the Kanban receipt contract. Concurrent calls with the same key
    // must read each other's committed receipt before they can change a note.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${lockKey}, 0))`;
    const existing = await tx.noteEditReceipt.findUnique({
      where: { ownerId_clientId_operationId: key },
      select: receiptSummary,
    });
    if (!existing) return execute(tx, { ...key, tool, inputHash });
    if (input.id && input.id !== existing.noteId) await requireActiveNote(tx, ownerId, input.id);
    await requireActiveNote(tx, ownerId, existing.noteId);
    if (existing.inputHash !== inputHash) {
      throw new OutlineMcpError("operation_id_reused", "This operation ID is already bound to another input.");
    }
    return receiptResult(existing, true);
  }, { isolationLevel: "ReadCommitted" });
}

export async function recordNoteReceipt(
  tx: Prisma.TransactionClient,
  receipt: NewReceipt,
  note: { id: string; revision: number; updatedAt: Date },
  change: { previousRevision: number | null; summary: string; previousBody?: string },
) {
  const row = await tx.noteEditReceipt.create({
    data: {
      ...receipt,
      ...change,
      noteId: note.id,
      revision: note.revision,
      noteUpdatedAt: note.updatedAt,
      noteUrl: noteUrl(note.id),
      appliedAt: new Date(),
    },
    select: receiptSummary,
  });

  if (change.previousBody !== undefined) {
    // The guarded write holds the note lock until both receipt changes commit.
    const expired = await tx.noteEditReceipt.findFirst({
      where: { ownerId: receipt.ownerId, noteId: note.id, previousBody: { not: null } },
      orderBy: { revision: "desc" },
      skip: RECOVERY_SNAPSHOTS_PER_NOTE,
      select: { revision: true },
    });
    if (expired) {
      await tx.noteEditReceipt.updateMany({
        where: { ownerId: receipt.ownerId, noteId: note.id, previousBody: { not: null }, revision: { lte: expired.revision } },
        data: { previousBody: null },
      });
    }
  }
  return receiptResult(row);
}

const EDIT_PAGE_SIZE = 20;
export const STALE_AI_EDIT_MESSAGE = "This note changed after the AI edit.";

export function listNoteEdits(ownerId: string, { id, cursor }: { id: string; cursor?: string }) {
  return prisma.$transaction(async (tx) => {
    const note = await tx.note.findFirst({ where: { id, ownerId }, select: { revision: true } });
    if (!note) throw new OutlineMcpError("not_found", "Note not found.");

    const where = { ownerId, noteId: id };
    if (cursor && !await tx.noteEditReceipt.findFirst({ where: { ...where, id: cursor }, select: { id: true } })) {
      throw new OutlineMcpError("invalid", "Invalid note edit cursor.");
    }
    const rows = await tx.noteEditReceipt.findMany({
      where,
      ...(cursor && { cursor: { id: cursor }, skip: 1 }),
      orderBy: [{ revision: "desc" }, { appliedAt: "desc" }, { id: "desc" }],
      take: EDIT_PAGE_SIZE + 1,
      select: {
        id: true, clientId: true, source: true, tool: true, summary: true,
        appliedAt: true, previousRevision: true, revision: true,
      },
    });
    const page = rows.slice(0, EDIT_PAGE_SIZE);
    const snapshots = await tx.noteEditReceipt.findMany({
      where: { ...where, id: { in: page.map((row) => row.id) }, previousBody: { not: null } },
      select: { id: true },
    });
    const recoverable = new Set(snapshots.map((row) => row.id));
    return {
      id,
      revision: note.revision,
      items: page.map(({ appliedAt, ...row }) => ({
        ...row,
        appliedAt: appliedAt.toISOString(),
        hasEarlierVersion: recoverable.has(row.id),
      })),
      nextCursor: rows.length > EDIT_PAGE_SIZE ? page.at(-1)?.id : undefined,
    };
  }, { isolationLevel: "RepeatableRead" });
}

export async function readNoteEditSnapshot(tx: Prisma.TransactionClient, ownerId: string, receiptId: string) {
  const edit = await tx.noteEditReceipt.findFirst({
    where: { id: receiptId, ownerId },
    select: { noteId: true, revision: true, previousBody: true },
  });
  if (!edit) throw new OutlineMcpError("not_found", "Edit not found.");
  if (edit.previousBody === null) throw new OutlineMcpError("invalid", "An earlier version is no longer available.");
  return { ...edit, previousBody: edit.previousBody };
}

const UNDO_TOOL = "outline_undo_edit";

async function undoNoteEdit(tx: Prisma.TransactionClient, receipt: NewReceipt, receiptId: string) {
  const edit = await readNoteEditSnapshot(tx, receipt.ownerId, receiptId);
  const result = await writeNote(tx, {
    ownerId: receipt.ownerId,
    id: edit.noteId,
    expected: { revision: edit.revision },
    changes: { body: edit.previousBody },
  });
  if (!result.ok) {
    if ("missing" in result) throw new OutlineMcpError("not_found", "Note not found.");
    throw new OutlineMcpError("conflict", STALE_AI_EDIT_MESSAGE, { current: { revision: result.current.revision } });
  }
  const recorded = await recordNoteReceipt(tx, receipt, result.note, {
    previousRevision: edit.revision,
    summary: "Restored the earlier note text.",
  });
  return { note: result.note, receipt: recorded };
}

export function outlineUndoEdit(userId: string, clientId: string, input: { receiptId: string; operationId: string }) {
  return withNoteReceipt({ userId, clientId, tool: UNDO_TOOL, input }, async (tx, receipt) =>
    (await undoNoteEdit(tx, receipt, input.receiptId)).receipt);
}

export async function undoWebNoteEdit(ownerId: string, receiptId: string) {
  const receipt = {
    ownerId,
    clientId: "",
    operationId: randomUUID(),
    inputHash: createHash("sha256").update(JSON.stringify([UNDO_TOOL, receiptId])).digest("hex"),
    source: "web",
    tool: UNDO_TOOL,
  } as const;
  return (await prisma.$transaction((tx) => undoNoteEdit(tx, receipt, receiptId))).note;
}
