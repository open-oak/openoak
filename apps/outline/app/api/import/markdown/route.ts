import { createHash, randomUUID } from "node:crypto";
import { auth } from "@/lib/auth-server";
import { ensureNotesProfile } from "@/lib/notes-data";
import { MAX_MARKDOWN_FILES, MAX_MARKDOWN_REQUEST_BYTES } from "@/lib/markdown-import-limits";
import { replaceNoteLinks } from "@/lib/note-links";
import { parseMarkdownImport } from "@/lib/markdown-import";
import { MAX_NOTE_BODY_LENGTH } from "@/lib/note-validation";
import { prisma } from "@/lib/prisma";
import { firstAppendRank, lockNoteOrder } from "@/lib/note-order";
import { NOTE_RANK_STEP } from "@/lib/note-ranks";
import { BodyTooLargeError, readLimitedText } from "../../../../../../shared/read-limited-text";

export const dynamic = "force-dynamic";

function respond(body: object, status = 200) {
  return Response.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
}

function fail(error: string, status: number) {
  return respond({ error }, status);
}

function importId(...parts: string[]) {
  return "md_" + createHash("sha256").update(JSON.stringify(parts)).digest("hex");
}

export async function POST(request: Request) {
  const origin = request.headers.get("origin");
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  if (origin ? URL.parse(origin)?.host !== host : request.headers.get("sec-fetch-site") !== "same-origin") {
    return fail("Cross-site import requests are not allowed.", 403);
  }
  if (!await auth.api.getSession({ headers: request.headers })) return fail("Sign in to import notes.", 401);
  if (request.headers.get("content-type")?.split(";")[0] !== "application/json") {
    return fail("Send the import as JSON.", 415);
  }

  let input;
  try {
    input = JSON.parse(await readLimitedText(request, MAX_MARKDOWN_REQUEST_BYTES));
  } catch (error) {
    return error instanceof BodyTooLargeError
      ? fail("The import request is too large.", 413)
      : fail("The import request is invalid.", 400);
  }
  if (!input || !["preview", "import", "copy"].includes(input.mode) ||
    !(input.folderId === null || (typeof input.folderId === "string" && input.folderId.length > 0 && input.folderId.length <= 160)) ||
    !Array.isArray(input.files) || input.files.length < 1 || input.files.length > MAX_MARKDOWN_FILES ||
    (input.mode === "copy" && (typeof input.operationId !== "string" || !/^[\da-f-]{36}$/i.test(input.operationId)))) {
    return fail("The import request is invalid.", 400);
  }
  const { profile } = await ensureNotesProfile();
  const folderId: string | null = input.folderId;
  const files: (ReturnType<typeof parseMarkdownImport> & { bytes: number; id: string })[] = [];
  for (const file of input.files) {
    if (typeof file?.name !== "string" || file.name.length > 255 || !/\.md$/i.test(file.name) || typeof file.content !== "string") {
      return fail("Select Markdown (.md) files.", 400);
    }
    const bytes = Buffer.byteLength(file.content);
    try {
      const parsed = parseMarkdownImport(file.name, file.content);
      if (parsed.body.length > MAX_NOTE_BODY_LENGTH) return fail("Each converted note body must be 80,000 characters or fewer.", 413);
      files.push({ ...parsed, bytes, id: importId(profile.id, parsed.title, parsed.body) });
    } catch {
      return fail("A Markdown file could not be converted.", 422);
    }
  }

  const result = await prisma.$transaction(async (tx) => {
    if (input.mode !== "preview") await lockNoteOrder(tx, profile.id);
    if (folderId && !await tx.folder.findFirst({ where: { id: folderId, ownerId: profile.id }, select: { id: true } })) {
      return null;
    }
    const ids = files.map((file, index) => input.mode === "copy"
      ? importId(profile.id, folderId ?? "", input.operationId, file.id, String(index))
      : file.id);
    const notes = await tx.note.findMany({ where: { ownerId: profile.id, id: { in: ids } }, select: { id: true } });
    const trashed = await tx.noteTrash.findMany({ where: { ownerId: profile.id, noteId: { in: ids } }, select: { noteId: true } });
    const seen = new Set([...notes.map((note) => note.id), ...trashed.map((note) => note.noteId)]);
    const preview = files.map(({ title, bytes, checklistItems, warnings }, index) => {
      const id = ids[index];
      const duplicate = seen.has(id);
      seen.add(id);
      return { title, bytes, checklistItems, warnings, duplicate };
    });
    if (input.mode === "preview") return { files: preview, operationId: randomUUID() };

    const candidates = files.flatMap(({ body, title }, index) => preview[index].duplicate ? [] : [{
      id: ids[index], title, body, ownerId: profile.id, folderId,
    }]);
    if (candidates.length === 0) return { imported: 0, skipped: files.length };
    const firstRank = await firstAppendRank(tx, profile.id, candidates.length);
    const data = candidates.map((note, index) => ({ ...note, sortOrder: firstRank + index * NOTE_RANK_STEP }));
    const created = await tx.note.createManyAndReturn({ data, skipDuplicates: true, select: { id: true, ownerId: true, body: true } });
    for (const note of created) await replaceNoteLinks(tx, note);
    return { imported: created.length, skipped: files.length - created.length };
  }, { isolationLevel: "ReadCommitted" });
  return result ? respond(result) : fail("Folder not found.", 404);
}
