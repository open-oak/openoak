import { Prisma } from "@/generated/prisma/client";
import { todoDatabaseSchema } from "@/lib/prisma";
import { qualifiedTableName } from "@/lib/postgres-identifiers";
import { decodeTaskCursor } from "@/lib/task-pagination";
import { createTodoSyncEtag } from "@/lib/todo-sync-server";
import { getMyDayDates } from "@/lib/todo-day";
import { getRequestTimeZone } from "@/lib/todo-time-zone";
import type { TodoSyncRequest } from "@/lib/todo-sync";

type SyncUser = { id: string; name?: string | null; email?: string | null };
type SyncVersion = { defaultListId: string; timeZone: string; etag: string };

export async function getTodoSyncVersion(
  db: Prisma.TransactionClient,
  user: SyncUser,
  input: TodoSyncRequest,
  now: Date,
): Promise<SyncVersion | null> {
  const table = (name: string) => Prisma.raw(qualifiedTableName(todoDatabaseSchema, name));
  const activeCursor = decodeTaskCursor(input.activeCursor);
  const completedCursor = decodeTaskCursor(input.completedCursor);

  // The sidebar spans all readable lists. Only row IDs and revision tokens
  // are read into the fingerprint, even for tasks outside the requested page.
  // Include all memberships on those lists (sidebar member counts), but only
  // the caller's personal flags. Task revisions cover reminder and repeat
  // fields. Trash, push subscriptions and delivery receipts are not read.
  const [version] = await db.$queryRaw<{ defaultListId: string; fingerprint: string; timeZone: string }[]>`
    WITH readable_lists AS (
      SELECT "id", "ownerId", "kind", "syncRevision"
      FROM ${table("List")} l
      WHERE "ownerId" = ${user.id}
        OR ("kind" = 'CUSTOM' AND EXISTS (
          SELECT 1 FROM ${table("ListMember")} m
          WHERE m."listId" = l."id" AND m."userId" = ${user.id}
        ))
    ), readable_tasks AS (
      SELECT t."id", t."syncRevision"
      FROM ${table("Task")} t JOIN readable_lists l ON l."id" = t."listId"
    ), dependencies AS (
      SELECT 'list' AS kind, "id" AS id, "syncRevision" AS revision FROM readable_lists
      UNION ALL
      SELECT 'membership', json_build_array(m."listId", m."userId")::text, NULL::uuid
      FROM ${table("ListMember")} m JOIN readable_lists l ON l."id" = m."listId"
      UNION ALL
      SELECT 'profile', p."id", p."syncRevision" FROM ${table("TodoProfile")} p
      WHERE p."id" = ${user.id} OR p."id" IN (SELECT "ownerId" FROM readable_lists)
      UNION ALL
      SELECT 'task', "id", "syncRevision" FROM readable_tasks
      UNION ALL
      SELECT 'step', s."id", s."syncRevision" FROM ${table("Subtask")} s
      JOIN readable_tasks t ON t."id" = s."taskId"
      UNION ALL
      SELECT 'personal', p."taskId", p."syncRevision" FROM ${table("TaskPersonalState")} p
      JOIN readable_tasks t ON t."id" = p."taskId" WHERE p."userId" = ${user.id}
    )
    SELECT l."id" AS "defaultListId", p."timeZone", (
      SELECT encode(sha256(convert_to(string_agg(
        json_build_array(kind, id, revision)::text, '' ORDER BY kind COLLATE "C", id COLLATE "C"
      ), 'UTF8')), 'hex') FROM dependencies
    ) AS fingerprint
    FROM readable_lists l JOIN ${table("TodoProfile")} p ON p."id" = l."ownerId"
    WHERE l."ownerId" = ${user.id} AND l."kind" = 'DEFAULT'
      AND p."displayName" IS NOT DISTINCT FROM ${user.name || null}::text
      AND p."email" IS NOT DISTINCT FROM ${user.email || null}::text
      AND (${activeCursor}::text IS NULL OR EXISTS (SELECT 1 FROM readable_tasks WHERE "id" = ${activeCursor}))
      AND (${completedCursor}::text IS NULL OR EXISTS (SELECT 1 FROM readable_tasks WHERE "id" = ${completedCursor}))
    ORDER BY l."id" ASC
    LIMIT 1
  `;
  // A missing profile/default list needs the normal bootstrap path. A stale
  // cursor may point outside the readable set but still affect Prisma's page.
  if (!version) return null;
  // The device cookie can override the stored zone. Day rollover can change
  // My Day flags and Planned counts even when no rows have changed.
  const timeZone = await getRequestTimeZone(version.timeZone);
  return {
    timeZone,
    defaultListId: version.defaultListId,
    etag: createTodoSyncEtag({
      format: "todo-sync-version-1",
      userId: user.id,
      input,
      timeZone,
      today: getMyDayDates(timeZone, now).today,
      defaultListId: version.defaultListId,
      fingerprint: version.fingerprint,
    }),
  };
}
