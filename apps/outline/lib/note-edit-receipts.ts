import { createHash } from "node:crypto";
import type { Prisma } from "../generated/prisma/client";
import { OutlineMcpError, noteUrl } from "./mcp-note-common";
import { postgresSchemaName } from "./postgres-connection";
import { prisma } from "./prisma";

type ReceiptInput = {
  userId: string;
  clientId: string;
  tool: string;
  input: { operationId: string; id?: string };
};

type ReceiptKey = { ownerId: string; clientId: string; operationId: string };
type NewReceipt = ReceiptKey & { inputHash: string; tool: string };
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
