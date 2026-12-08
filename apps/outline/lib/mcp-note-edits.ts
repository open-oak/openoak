import { createHash } from "node:crypto";
import { OutlineMcpError, noteUrl } from "./mcp-note-common";
import { insertMarkdown, parseNoteBlocks, setTaskChecked } from "./note-blocks";
import { RICH_TEXT_PREFIX } from "./note-markdown";
import { storedNoteBodyToMarkdown } from "./note-markdown-server";
import { checkNoteBody, isNoteRevision, MAX_NOTE_BODY_LENGTH, NoteBodyLimitError } from "./note-validation";
import { recordNoteReceipt, withNoteReceipt } from "./note-edit-receipts";
import { writeNote } from "./note-write";
import { prisma } from "./prisma";

type NoteVersion = { id: string; revision: number };
type EditPrecondition = NoteVersion & { operationId: string };
type OutlineEdit =
  | { tool: "outline_append_to_note"; input: EditPrecondition & { markdown: string } }
  | { tool: "outline_insert_under_heading"; input: EditPrecondition & { heading: string | string[]; markdown: string } }
  | { tool: "outline_set_checklist_item"; input: EditPrecondition & { ref: string; checked: boolean } };

const BLOCK_PAGE_BYTES = 1024 * 1024;
const HEADING_CANDIDATE_LIMIT = 20;

function conflict(revision: number, message: string) {
  return new OutlineMcpError("conflict", message, { current: { revision } });
}

function positionToken(kind: "cursor" | "block", { id, revision }: NoteVersion, position: number) {
  const digest = createHash("sha256").update(JSON.stringify([kind, id, revision, position])).digest("base64url");
  return `${revision}.${position}.${digest}`;
}

function readPosition(kind: "cursor" | "block", note: NoteVersion, token: string) {
  const match = /^(\d+)\.(\d+)\.[\w-]{43}$/.exec(token);
  const revision = Number(match?.[1]);
  const position = Number(match?.[2]);
  const label = kind === "cursor" ? "Block cursor" : "Block reference";
  if (!isNoteRevision(revision) || !Number.isSafeInteger(position) || position < 0
    || token !== positionToken(kind, { id: note.id, revision }, position)) {
    throw new OutlineMcpError("invalid", `${label} is invalid for this note.`);
  }
  if (revision !== note.revision) {
    throw conflict(note.revision, `${label} is stale. Reread the note blocks.`);
  }
  return position;
}

export async function outlineReadNoteBlocks(userId: string, input: { id: string; cursor?: string; limit?: number }) {
  const note = await prisma.note.findFirst({
    where: { ownerId: userId, id: input.id },
    select: { id: true, revision: true, body: true },
  });
  if (!note) throw new OutlineMcpError("not_found", "Note not found.");
  const offset = input.cursor ? readPosition("cursor", note, input.cursor) : 0;
  const body = storedNoteBodyToMarkdown(note.body);
  const { blocks } = parseNoteBlocks(body);
  const limit = Math.max(1, Math.min(50, input.limit ?? 20));
  const page = [];
  let bytes = 0;
  for (const [index, block] of blocks.slice(offset, offset + limit).entries()) {
    const item = {
      ref: positionToken("block", note, offset + index),
      kind: block.kind,
      markdown: body.slice(block.start, block.end),
      headingPath: block.headingPath,
      checked: block.checked,
    };
    bytes += Buffer.byteLength(JSON.stringify(item)) + 1;
    if (bytes > BLOCK_PAGE_BYTES - 1024) {
      if (!page.length) throw new OutlineMcpError("invalid", "This block is too large to page. Read it with outline_get_note.");
      break;
    }
    page.push(item);
  }
  const next = offset + page.length;
  return {
    id: note.id,
    revision: note.revision,
    url: noteUrl(note.id),
    blocks: page,
    nextCursor: next < blocks.length ? positionToken("cursor", note, next) : undefined,
  };
}

function headingOffset(body: string, target: string | string[]) {
  const { headings } = parseNoteBlocks(body);
  const matches = headings.filter(({ headingPath }) => typeof target === "string"
    ? headingPath.at(-1) === target
    : target.length === headingPath.length && target.every((name, index) => name === headingPath[index]));
  if (matches.length === 1) return matches[0].sectionEnd;
  const candidates = matches.length ? matches : headings;
  throw new OutlineMcpError("invalid", matches.length ? "The heading is ambiguous. Use a unique heading path." : "Heading not found.", {
    candidates: candidates.slice(0, HEADING_CANDIDATE_LIMIT).map(({ headingPath }) => headingPath),
    candidateCount: candidates.length,
  });
}

function checkedBody(body: string, edit: OutlineEdit) {
  if (edit.tool === "outline_set_checklist_item") {
    const { input } = edit;
    const position = readPosition("block", input, input.ref);
    const block = parseNoteBlocks(body).blocks[position];
    if (block?.checkbox === undefined) throw new OutlineMcpError("invalid", "The block reference must identify a checklist item.");
    if (block.checked === input.checked) return { body, summary: "Checklist item already had the requested state." };

    const updated = setTaskChecked(body, block.checkbox, input.checked);
    const rechecked = parseNoteBlocks(updated).blocks[position];
    if (rechecked?.checkbox !== block.checkbox || rechecked.checked !== input.checked) {
      throw new OutlineMcpError("invalid", "The checklist item's source could not be updated safely.");
    }
    return { body: updated, summary: input.checked ? "Checked checklist item." : "Unchecked checklist item." };
  }

  if (!edit.input.markdown.trim()) throw new OutlineMcpError("invalid", "Provide Markdown with content.");
  const append = edit.tool === "outline_append_to_note";
  const offset = append ? body.length : headingOffset(body, edit.input.heading);
  const edited = insertMarkdown(body, offset, edit.input.markdown);
  if (edited === null) throw new OutlineMcpError("invalid", "The insertion would cross a code or HTML block boundary.");
  if (edited.startsWith(RICH_TEXT_PREFIX)) throw new OutlineMcpError("invalid", "This note body starts with a reserved marker.");
  return { body: edited, summary: append ? "Appended Markdown." : "Inserted Markdown under a heading." };
}

export function outlineEditNote(userId: string, clientId: string, edit: OutlineEdit) {
  const { id, revision } = edit.input;
  if (!isNoteRevision(revision)) throw new OutlineMcpError("invalid", "Provide the note's current revision.");

  return withNoteReceipt({ userId, clientId, ...edit }, async (tx, receipt) => {
    let previousBody: string | undefined;
    let summary = "";
    const result = await writeNote(tx, {
      ownerId: userId,
      id,
      expected: { revision },
      async editBody(stored) {
        const markdown = storedNoteBodyToMarkdown(stored);
        const change = checkedBody(markdown, edit);
        summary = change.summary;
        if (change.body === markdown) return stored;
        try {
          checkNoteBody(change.body);
        } catch (error) {
          if (!(error instanceof NoteBodyLimitError)) throw error;
          throw new OutlineMcpError("invalid", error.message, { field: "body", maxLength: MAX_NOTE_BODY_LENGTH });
        }
        previousBody = stored;
        return change.body;
      },
    });
    if (!result.ok) {
      if ("missing" in result) throw new OutlineMcpError("not_found", "Note not found.");
      throw conflict(result.current.revision, "The note changed. Reread it before editing again.");
    }
    return recordNoteReceipt(tx, receipt, result.note, { previousRevision: revision, previousBody, summary });
  });
}
