export const MAX_NOTE_TITLE_LENGTH = 160;
export const MAX_NOTE_BODY_LENGTH = 80_000;
export const MAX_NOTE_SORT_ORDER = 2_147_483_647;

export function cleanNoteTitle(title: string) {
  const trimmed = title.trim().slice(0, MAX_NOTE_TITLE_LENGTH);
  return trimmed || "Untitled note";
}

export const NOTE_BODY_LIMIT_MESSAGE = "A note body has an 80,000 character limit.";

export class NoteBodyLimitError extends Error {
  constructor() {
    super(NOTE_BODY_LIMIT_MESSAGE);
  }
}

export function checkNoteBody(body: string) {
  if (body.length > MAX_NOTE_BODY_LENGTH) throw new NoteBodyLimitError();
  return body;
}

export function isNoteRevision(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 2_147_483_647;
}
