import type { Prisma } from "../generated/prisma/client";
import { OutlineMcpError, noteUrl } from "./mcp-note-common";
import { withNoteReceipt, recordNoteReceipt } from "./note-edit-receipts";
export { OutlineMcpError, type OutlineMcpErrorCode } from "./mcp-note-common";
export { outlineReadNoteBlocks, outlineEditNote, outlinePreviewEdit } from "./mcp-note-edits";
export { listNoteEdits, outlineUndoEdit } from "./note-edit-receipts";
import { lockNoteOrder } from "./note-order";
import { createOwnedNote } from "./note-create";
import { parseDailyDate } from "./daily-date";
import { openDailyNote } from "./daily-notes";
import { findNoteBacklinks } from "./note-links";
import { prepareNoteBody, writeNote, type NoteChanges, type NoteVersion } from "./note-write";
import type { NoteConflict } from "./types";
import { prisma } from "./prisma";
import { noteSearchFilter } from "./note-search";
import { storedNoteBodyToMarkdown } from "./note-markdown-server";
import { cleanNoteTitle, isNoteRevision, MAX_NOTE_BODY_LENGTH, NoteBodyLimitError } from "./note-validation";
import { cleanFolderName, folderNameKey } from "./folder-validation";

const ACCENT_COLORS = new Set(["default", "green", "blue", "purple", "coral", "gold"]);
const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 100;

export type OutlineMcpNote = {
  id: string;
  revision: number;
  title: string;
  body: string;
  color: string;
  sortOrder: number;
  folder: { id: string; name: string } | null;
  createdAt: string;
  updatedAt: string;
  url: string;
};

export type OutlineMcpFolder = {
  id: string;
  name: string;
  noteCount: number;
  createdAt: string;
  updatedAt: string;
};

function pageSize(limit?: number) {
  return Math.max(1, Math.min(MAX_LIMIT, Math.trunc(limit ?? DEFAULT_LIMIT)));
}

function parseCursor(cursor?: string) {
  if (!cursor) return 0;
  try {
    const value = Number.parseInt(Buffer.from(cursor, "base64url").toString("utf8"), 10);
    if (!Number.isSafeInteger(value) || value < 0) throw new Error();
    return value;
  } catch {
    throw new OutlineMcpError("invalid", "Invalid pagination cursor.");
  }
}

function nextCursor(offset: number, hasMore: boolean, limit: number) {
  return hasMore ? Buffer.from(String(offset + limit)).toString("base64url") : undefined;
}

function expectedDate(value: string) {
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) throw new OutlineMcpError("invalid", "expectedUpdatedAt must be an ISO timestamp.");
  return parsed;
}

async function serializeNote(note: {
  id: string;
  revision: number;
  title: string;
  body: string;
  color: string;
  sortOrder: number;
  folder: { id: string; name: string } | null;
  createdAt: Date;
  updatedAt: Date;
}): Promise<OutlineMcpNote> {
  return {
    id: note.id,
    revision: note.revision,
    title: note.title,
    body: await storedNoteBodyToMarkdown(note.body),
    color: ACCENT_COLORS.has(note.color) ? note.color : "default",
    sortOrder: note.sortOrder,
    folder: note.folder,
    createdAt: note.createdAt.toISOString(),
    updatedAt: note.updatedAt.toISOString(),
    url: noteUrl(note.id),
  };
}

function serializeFolder(folder: {
  id: string;
  name: string;
  createdAt: Date;
  updatedAt: Date;
  _count: { notes: number };
}): OutlineMcpFolder {
  return {
    id: folder.id,
    name: folder.name,
    noteCount: folder._count.notes,
    createdAt: folder.createdAt.toISOString(),
    updatedAt: folder.updatedAt.toISOString(),
  };
}

async function ensureProfile(userId: string, db: Prisma.TransactionClient = prisma) {
  await db.notesProfile.upsert({ where: { id: userId }, create: { id: userId }, update: {} });
}

async function ensureOwnedFolder(userId: string, folderId: string, db: Prisma.TransactionClient = prisma) {
  const folder = await db.folder.findFirst({ where: { id: folderId, ownerId: userId }, select: { id: true } });
  if (!folder) throw new OutlineMcpError("not_found", "Folder not found.");
}

export async function outlineListFolders(userId: string) {
  const folders = await prisma.folder.findMany({
    where: { ownerId: userId },
    orderBy: [{ nameKey: "asc" }, { createdAt: "asc" }],
    include: { _count: { select: { notes: true } } },
  });
  return { items: folders.map(serializeFolder) };
}

export async function outlineCreateFolder(userId: string, input: { name: string }) {
  await ensureProfile(userId);
  const name = cleanFolderName(input.name);
  if (!name) throw new OutlineMcpError("invalid", "Folder name is required.");
  const nameKey = folderNameKey(name);
  const duplicate = await prisma.folder.findFirst({ where: { ownerId: userId, nameKey }, select: { id: true } });
  if (duplicate) throw new OutlineMcpError("conflict", "A folder with that name already exists.");
  const folder = await prisma.folder.create({
    data: { ownerId: userId, name, nameKey },
    include: { _count: { select: { notes: true } } },
  });
  return serializeFolder(folder);
}

export async function outlineUpdateFolder(userId: string, input: { id: string; expectedUpdatedAt: string; name: string }) {
  const expected = expectedDate(input.expectedUpdatedAt);
  const name = cleanFolderName(input.name);
  if (!name) throw new OutlineMcpError("invalid", "Folder name is required.");
  const nameKey = folderNameKey(name);
  const duplicate = await prisma.folder.findFirst({ where: { ownerId: userId, nameKey, id: { not: input.id } }, select: { id: true } });
  if (duplicate) throw new OutlineMcpError("conflict", "A folder with that name already exists.");
  const updated = await prisma.folder.updateMany({
    where: { id: input.id, ownerId: userId, updatedAt: expected },
    data: { name, nameKey },
  });
  if (!updated.count) {
    const current = await prisma.folder.findFirst({ where: { id: input.id, ownerId: userId }, select: { updatedAt: true } });
    if (!current) throw new OutlineMcpError("not_found", "Folder not found.");
    throw new OutlineMcpError("conflict", "The folder changed after it was read.", { currentUpdatedAt: current.updatedAt.toISOString() });
  }
  const folder = await prisma.folder.findUnique({ where: { id: input.id }, include: { _count: { select: { notes: true } } } });
  if (!folder) throw new OutlineMcpError("not_found", "Folder not found.");
  return serializeFolder(folder);
}

export async function outlineDeleteFolder(userId: string, input: { id: string; expectedUpdatedAt: string }) {
  const expected = expectedDate(input.expectedUpdatedAt);
  return prisma.$transaction(async (tx) => {
    const current = await tx.folder.findFirst({ where: { id: input.id, ownerId: userId }, select: { updatedAt: true } });
    if (!current) return { id: input.id, deleted: false, alreadyAbsent: true, movedNoteCount: 0 };
    if (current.updatedAt.getTime() !== expected.getTime()) {
      throw new OutlineMcpError("conflict", "The folder changed after it was read.", { currentUpdatedAt: current.updatedAt.toISOString() });
    }
    const moved = await tx.note.updateMany({ where: { ownerId: userId, folderId: input.id }, data: { folderId: null } });
    const deleted = await tx.folder.deleteMany({ where: { id: input.id, ownerId: userId, updatedAt: expected } });
    if (!deleted.count) throw new OutlineMcpError("conflict", "The folder changed while it was being deleted.");
    return { id: input.id, deleted: true, alreadyAbsent: false, movedNoteCount: moved.count };
  });
}

export async function outlineListNotes(userId: string, input: { query?: string; folderId?: string | null; limit?: number; cursor?: string } = {}) {
  const limit = pageSize(input.limit);
  const offset = parseCursor(input.cursor);
  const query = input.query?.trim();
  if (input.folderId) await ensureOwnedFolder(userId, input.folderId);
  const notes = await prisma.note.findMany({
    where: {
      ownerId: userId,
      ...(input.folderId === undefined ? {} : { folderId: input.folderId }),
      ...(query ? noteSearchFilter(query) : {}),
    },
    orderBy: [{ updatedAt: "desc" }, { id: "asc" }],
    skip: offset,
    take: limit + 1,
    include: { folder: { select: { id: true, name: true } } },
  });
  const page = notes.slice(0, limit);
  return { items: await Promise.all(page.map(serializeNote)), nextCursor: nextCursor(offset, notes.length > limit, limit) };
}

export async function outlineOpenDailyNote(userId: string, input: { date: string; create?: boolean }) {
  const date = parseDailyDate(input.date);
  if (!date) throw new OutlineMcpError("invalid", "Provide a valid date in YYYY-MM-DD format.");
  const result = await openDailyNote(userId, date, input.create === true);
  return result.status === "found"
    ? { status: result.status, date: input.date, note: await serializeNote(result.note) }
    : { status: result.status, date: input.date };
}

export async function outlineGetNote(userId: string, id: string) {
  const note = await prisma.note.findFirst({ where: { id, ownerId: userId }, include: { folder: { select: { id: true, name: true } } } });
  if (!note) throw new OutlineMcpError("not_found", "Note not found.");
  return { ...await serializeNote(note), backlinks: await findNoteBacklinks(prisma, userId, id) };
}

type CreateNoteInput = { title?: string; body?: string; color?: string; folderId?: string | null };

async function createNote(db: Prisma.TransactionClient, userId: string, input: CreateNoteInput) {
  await lockNoteOrder(db, userId);
  await ensureProfile(userId, db);
  const folderId = input.folderId ?? null;
  if (folderId) await ensureOwnedFolder(userId, folderId, db);
  return createOwnedNote(db, userId, {
    title: input.title ?? "Untitled note",
    body: await mcpNoteBody(input.body ?? ""),
    color: input.color && ACCENT_COLORS.has(input.color) ? input.color : "default",
    folderId,
  });
}

export async function outlineCreateNote(userId: string, input: CreateNoteInput) {
  const note = await prisma.$transaction((tx) => createNote(tx, userId, input), { isolationLevel: "ReadCommitted" });
  return serializeNote(note);
}

export async function outlineCreateNoteWithReceipt(
  userId: string,
  clientId: string,
  input: CreateNoteInput & { operationId: string },
) {
  return withNoteReceipt({ userId, clientId, tool: "outline_create_note", input }, async (tx, receipt) => {
    const note = await createNote(tx, userId, input);
    return recordNoteReceipt(tx, receipt, note, { previousRevision: null, summary: "Created note." });
  });
}

type NotePrecondition = { id: string; revision?: number; expectedUpdatedAt?: string };

function noteVersion(input: NotePrecondition): NoteVersion {
  const updatedAt = input.expectedUpdatedAt === undefined ? undefined : expectedDate(input.expectedUpdatedAt);
  if (input.revision !== undefined) {
    if (!isNoteRevision(input.revision)) throw new OutlineMcpError("invalid", "revision must be a non-negative integer.");
    return { revision: input.revision, updatedAt };
  }
  if (updatedAt) return { updatedAt };
  throw new OutlineMcpError("invalid", "Provide revision or expectedUpdatedAt.");
}

async function mcpNoteBody(body: string) {
  try {
    return await prepareNoteBody(body);
  } catch (error) {
    if (!(error instanceof NoteBodyLimitError)) throw error;
    throw new OutlineMcpError("invalid", error.message, { field: "body", maxLength: MAX_NOTE_BODY_LENGTH });
  }
}

async function noteConflict(result: NoteConflict) {
  const { current } = result;
  return new OutlineMcpError("conflict", "The note changed after it was read.", {
    currentUpdatedAt: current.updatedAt,
    current: { ...current, body: await storedNoteBodyToMarkdown(current.body) },
  });
}

export async function outlineUpdateNote(
  userId: string,
  input: NotePrecondition & NoteChanges,
) {
  const expected = noteVersion(input);
  const changes: NoteChanges = {};
  if (typeof input.title === "string") changes.title = cleanNoteTitle(input.title);
  if (typeof input.body === "string") changes.body = await mcpNoteBody(input.body);
  if (typeof input.color === "string") {
    if (!ACCENT_COLORS.has(input.color)) throw new OutlineMcpError("invalid", "Invalid note color.");
    changes.color = input.color;
  }
  if (input.folderId !== undefined) {
    if (input.folderId) await ensureOwnedFolder(userId, input.folderId);
    changes.folderId = input.folderId;
  }
  if (!Object.keys(changes).length) throw new OutlineMcpError("invalid", "Provide at least one note field to update.");

  const result = await prisma.$transaction((tx) => writeNote(tx, { id: input.id, ownerId: userId, expected, changes }));
  if (result.ok) return serializeNote(result.note);
  if ("missing" in result) throw new OutlineMcpError("not_found", "Note not found.");
  throw await noteConflict(result);
}

export async function outlineDeleteNote(userId: string, input: NotePrecondition) {
  const expected = noteVersion(input);
  const result = await prisma.$transaction((tx) => writeNote(tx, { id: input.id, ownerId: userId, expected, trash: true }));
  if (result.ok) return { id: input.id, deleted: true, alreadyAbsent: false, revision: result.note.revision };
  if ("missing" in result) return { id: input.id, deleted: false, alreadyAbsent: true };
  throw await noteConflict(result);
}

export { noteSearchSnippet } from "./note-snippet";
