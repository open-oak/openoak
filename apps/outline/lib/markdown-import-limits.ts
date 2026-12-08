import { MAX_NOTE_BODY_LENGTH } from "./note-validation.ts";

export const MAX_MARKDOWN_FILE_BYTES = MAX_NOTE_BODY_LENGTH;
export const MAX_MARKDOWN_FILES = 20;
// JSON escaping can increase the size of the original file contents.
export const MAX_MARKDOWN_REQUEST_BYTES = 4 * 1024 * 1024;
