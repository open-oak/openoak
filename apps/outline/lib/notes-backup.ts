import { MAX_FOLDER_NAME_LENGTH } from "@/lib/folder-validation";
import { MAX_NOTE_BODY_LENGTH, MAX_NOTE_TITLE_LENGTH } from "@/lib/note-validation";
import { MIN_RANK, MAX_RANK } from "@/lib/note-ranks";
import { isAccentColor, isColorMode, isWallpaperId } from "@/lib/notes-data";

/** Backups made before daily notes were removed may still carry this profile field. */
const MAX_DAILY_NOTE_TEMPLATE_LENGTH = 10_000;

export class BackupFormatError extends Error {}

function record(value: unknown, fields: string[], optional: string[] = []) {
  if (!value || typeof value !== "object" || Array.isArray(value) ||
      !fields.every((key) => Object.hasOwn(value, key)) ||
      Object.keys(value).some((key) => !fields.includes(key) && !optional.includes(key))) {
    throw new BackupFormatError("The backup has missing or unexpected fields.");
  }
  return value as Record<string, unknown>;
}

function text(value: unknown, max = Infinity, min = 0) {
  if (typeof value !== "string" || value.length < min || value.length > max ||
      value.includes("\0") || /[\uD800-\uDFFF]/u.test(value)) {
    throw new BackupFormatError("The backup contains invalid text.");
  }
  return value;
}

function id(value: unknown) {
  const result = text(value, 160, 1);
  if (!/^[\w-]+$/.test(result)) throw new BackupFormatError("The backup contains an invalid ID.");
  return result;
}

function date(value: unknown) {
  const result = typeof value === "string" ? new Date(value) : new Date(NaN);
  if (!Number.isFinite(result.getTime()) || result.toISOString() !== value) {
    throw new BackupFormatError("The backup contains an invalid date.");
  }
  return result;
}

function list<T>(value: unknown, parse: (item: unknown) => T) {
  if (!Array.isArray(value)) throw new BackupFormatError("The backup contains an invalid list.");
  return value.map(parse);
}

function parseSettings(value: unknown) {
  const { id: ownerId, colorMode, accentColor, wallpaper, wallpaperBlur, glassEnabled, sidebarTransparent, dailyNoteTemplate } =
    record(value, ["id", "colorMode", "accentColor", "wallpaper", "wallpaperBlur", "glassEnabled", "sidebarTransparent"], ["dailyNoteTemplate"]);
  if (dailyNoteTemplate !== undefined) text(dailyNoteTemplate, MAX_DAILY_NOTE_TEMPLATE_LENGTH);
  if (!isColorMode(colorMode) || !isAccentColor(accentColor) || !isWallpaperId(wallpaper) ||
      typeof wallpaperBlur !== "boolean" || typeof glassEnabled !== "boolean" || typeof sidebarTransparent !== "boolean") {
    throw new BackupFormatError("The backup contains invalid appearance settings.");
  }
  return { ownerId: id(ownerId), appearance: { colorMode, accentColor, wallpaper, wallpaperBlur, glassEnabled, sidebarTransparent } };
}

function parseFolder(value: unknown) {
  const folder = record(value, ["id", "name", "createdAt", "updatedAt"]);
  const name = text(folder.name, MAX_FOLDER_NAME_LENGTH, 1).trim();
  if (!name) throw new BackupFormatError("The backup contains an empty folder name.");
  return { id: id(folder.id), name, createdAt: date(folder.createdAt), updatedAt: date(folder.updatedAt) };
}

const noteFields = ["id", "title", "body", "color", "sortOrder", "folderId", "createdAt", "updatedAt", "markdown"];

function noteData(note: Record<string, unknown>) {
  const { color, sortOrder } = note;
  if (!isAccentColor(color) || typeof sortOrder !== "number" || !Number.isInteger(sortOrder) ||
      sortOrder < MIN_RANK || sortOrder > MAX_RANK) {
    throw new BackupFormatError("The backup contains an invalid note color or order.");
  }
  text(note.markdown);
  return {
    title: text(note.title, MAX_NOTE_TITLE_LENGTH, 1),
    body: text(note.body, MAX_NOTE_BODY_LENGTH),
    color,
    sortOrder,
    folderId: note.folderId === null ? null : id(note.folderId),
    createdAt: date(note.createdAt),
    updatedAt: date(note.updatedAt),
  };
}

export function parseOutlineBackup(content: string) {
  let input: unknown;
  try {
    input = JSON.parse(content);
  } catch {
    throw new BackupFormatError("Choose a valid OpenOutline JSON backup.");
  }
  const backup = record(input, ["format", "version", "exportedAt", "settings", "folders", "notes", "deletedNotes"]);
  if (backup.format !== "openoutline" || backup.version !== 1) {
    throw new BackupFormatError("Choose a version 1 OpenOutline JSON backup.");
  }
  date(backup.exportedAt);
  const settings = parseSettings(backup.settings);
  const folders = list(backup.folders, parseFolder);
  const notes = list(backup.notes, (value) => {
    const note = record(value, noteFields);
    return { id: id(note.id), ...noteData(note) };
  });
  const deletedNotes = list(backup.deletedNotes, (value) => {
    const note = record(value, [...noteFields, "noteId", "deletedAt"]);
    id(note.id);
    return { id: id(note.noteId), deletedAt: date(note.deletedAt), ...noteData(note) };
  });

  const folderIds = new Set(folders.map((folder) => folder.id));
  const noteIds = new Set([...notes, ...deletedNotes].map((note) => note.id));
  if (folderIds.size !== folders.length || noteIds.size !== notes.length + deletedNotes.length) {
    throw new BackupFormatError("The backup contains duplicate IDs.");
  }
  return { ...settings, folders, notes, deletedNotes, noteIds };
}

export type OutlineBackup = ReturnType<typeof parseOutlineBackup>;
