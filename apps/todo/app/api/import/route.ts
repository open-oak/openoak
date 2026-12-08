import { NextRequest, NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { auth } from "@/lib/auth-server";
import { ensureTodoProfile } from "@/lib/auth";
import {
  ImportFormatError,
  parseImportFile,
  parsePlainText,
} from "@/lib/todo-import";
import { applyImport, previewImport } from "@/lib/todo-import-server";
import { parseTodoArchive } from "@/lib/todo-archive";
import { applyTodoRestore, previewTodoRestore } from "@/lib/todo-restore";
import { MAX_IMPORT_BYTES } from "@/lib/todo-validation";
import { normalizeTodoTimeZone } from "@/lib/todo-day";
import { BodyTooLargeError, readLimitedText } from "../../../../../shared/read-limited-text";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const responseHeaders = { "Cache-Control": "private, no-store, max-age=0" };

function fail(error: string, status: number) {
  return NextResponse.json({ error }, { status, headers: responseHeaders });
}

function sameOrigin(request: NextRequest) {
  const origin = request.headers.get("origin");
  if (!origin) return request.headers.get("sec-fetch-site") === "same-origin";
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

type ImportRequest = { preview: boolean; timeZone: string } & (
  | { kind: "file"; filename: string; content: string }
  | { kind: "text"; content: string; listName: string }
);

function parseBody(value: unknown): ImportRequest | null {
  if (!value || typeof value !== "object") return null;
  const body = value as Record<string, unknown>;
  if (typeof body.content !== "string") return null;
  if (body.preview !== undefined && typeof body.preview !== "boolean") return null;
  const options = { preview: body.preview === true, timeZone: normalizeTodoTimeZone(body.timeZone) };
  if (body.kind === "file") {
    return { ...options, kind: "file", filename: typeof body.filename === "string" ? body.filename.slice(0, 255) : "", content: body.content };
  }
  if (body.kind === "text") {
    return { ...options, kind: "text", content: body.content, listName: typeof body.listName === "string" ? body.listName : "" };
  }
  return null;
}

export async function POST(request: NextRequest) {
  if (!sameOrigin(request)) return fail("Cross-site import requests are not allowed.", 403);
  const session = await auth.api.getSession({ headers: request.headers });
  if (!session) return fail("Sign in to import tasks.", 401);
  if (!request.headers.get("content-type")?.includes("application/json")) return fail("Send the import as JSON.", 415);

  if (request.nextUrl.searchParams.get("format") === "opentodo") {
    return restoreExport(request, session.user.id);
  }

  let body: ImportRequest | null = null;
  try {
    body = parseBody(JSON.parse(await readLimitedText(request, MAX_IMPORT_BYTES + 4096)));
  } catch (error) {
    if (error instanceof BodyTooLargeError) return fail("The import is too large. The limit is 4 MB.", 413);
  }
  if (!body) return fail("The import request is not valid.", 400);

  let document;
  try {
    document = body.kind === "file"
      ? parseImportFile(body.filename, body.content, body.timeZone)
      : parsePlainText(body.content, body.listName);
  } catch (error) {
    if (error instanceof ImportFormatError) return fail(error.message, 422);
    throw error;
  }

  try {
    if (body.preview) {
      const summary = await previewImport(session.user.id, document);
      return NextResponse.json({ summary }, { headers: responseHeaders });
    }
    const user = await ensureTodoProfile();
    const summary = await applyImport(user.id, document);
    revalidatePath("/", "layout");
    return NextResponse.json({ summary }, { headers: responseHeaders });
  } catch (error) {
    console.error("Todo import failed:", error);
    return fail("The import could not finish. Try again.", 500);
  }
}

async function restoreExport(request: NextRequest, userId: string) {
  try {
    const archive = parseTodoArchive(await readLimitedText(request, MAX_IMPORT_BYTES));
    const preview = request.nextUrl.searchParams.get("preview") === "true";
    if (preview) {
      const summary = await previewTodoRestore(userId, archive);
      return NextResponse.json({ summary }, { headers: responseHeaders });
    }
    const user = await ensureTodoProfile();
    const summary = await applyTodoRestore(user.id, archive);
    revalidatePath("/", "layout");
    return NextResponse.json({ summary }, { headers: responseHeaders });
  } catch (error) {
    if (error instanceof BodyTooLargeError) return fail("The OpenTodo file is too large. The limit is 4 MiB.", 413);
    if (error instanceof ImportFormatError) return fail(error.message, 422);
    console.error("OpenTodo restore failed:", error);
    return fail("The restore could not finish. Try again.", 500);
  }
}
