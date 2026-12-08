import { createHash, createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { auth } from "@/lib/auth-server";
import { BACKUP_TOO_LARGE, MAX_BACKUP_BYTES } from "@/lib/backup-restore-types";
import { previewBackup, restoreBackup } from "@/lib/backup-restore";
import { BackupFormatError, parseOutlineBackup } from "@/lib/notes-backup";
import { BodyTooLargeError, readLimitedText } from "../../../../../../shared/read-limited-text";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

function respond(body: object, status = 200) {
  return Response.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
}

function fail(error: string, status: number) {
  return respond({ error }, status);
}

function sign(id: string, ownerId: string, digest: string) {
  return createHmac("sha256", auth.options.secret!)
    .update(JSON.stringify(["outline-backup-v1", id, ownerId, digest])).digest();
}

export async function POST(request: Request) {
  const origin = request.headers.get("origin");
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  if (origin ? URL.parse(origin)?.host !== host : request.headers.get("sec-fetch-site") !== "same-origin") {
    return fail("Cross-site import requests are not allowed.", 403);
  }
  const session = await auth.api.getSession({ headers: request.headers });
  if (!session) return fail("Sign in to restore a backup.", 401);
  if (request.headers.get("content-type")?.split(";")[0] !== "application/json") {
    return fail("Send the backup as JSON.", 415);
  }

  const { searchParams } = new URL(request.url);
  const mode = searchParams.get("mode");
  if (mode !== "preview" && mode !== "confirm") return fail("Choose preview or confirm.", 400);
  const appearance = searchParams.get("appearance");
  if (appearance !== null && appearance !== "true" && appearance !== "false") {
    return fail("The appearance option is invalid.", 400);
  }
  const ownerId = session.user.id;
  try {
    const content = await readLimitedText(request, MAX_BACKUP_BYTES);
    const digest = createHash("sha256").update(content).digest("hex");
    if (mode === "preview") {
      const summary = await previewBackup(ownerId, parseOutlineBackup(content));
      const id = randomUUID();
      const operationId = id + "." + sign(id, ownerId, digest).toString("hex");
      return respond({ summary, operationId });
    }

    const operationId = request.headers.get("x-restore-operation");
    const match = /^([a-f0-9-]{36})\.([a-f0-9]{64})$/.exec(operationId ?? "");
    if (!match || !timingSafeEqual(Buffer.from(match[2], "hex"), sign(match[1], ownerId, digest))) {
      return fail("Preview this backup before you confirm the restore.", 409);
    }
    const result = await restoreBackup(ownerId, parseOutlineBackup(content), match[1], appearance === "true");
    return respond(result);
  } catch (error) {
    if (error instanceof BodyTooLargeError) return fail(BACKUP_TOO_LARGE, 413);
    if (error instanceof BackupFormatError) return fail(error.message, 422);
    // Database errors can include backup data in their messages.
    console.error("OpenOutline backup restore failed", error instanceof Error ? error.name : "");
    return fail("The restore could not finish. Try again.", 500);
  }
}
