import { createHash, timingSafeEqual } from "node:crypto";
import { Prisma, type TodoReminderStatus } from "../generated/prisma/client";
import { qualifiedTableName } from "./postgres-identifiers";
import { prisma, todoDatabaseSchema } from "./prisma";
import { sendTodoPush, type PushSender } from "./todo-web-push";

const BATCH_SIZE = 6;
const DISPATCH_BUDGET_MS = 40_000;
const MAX_ATTEMPTS = 3;
const MAX_AGE = 24 * 60 * 60 * 1000;

type Target = { taskId: string; reminderAt: Date; deviceId: string; userId: string };

export function matchesDispatchSecret(secret: string | undefined, authorization: string | null) {
  const hash = (value: string) => createHash("sha256").update(value).digest();
  return Boolean(secret) && timingSafeEqual(hash(`Bearer ${secret}`), hash(authorization ?? ""));
}

export function pushOutcome(statusCode: number | null, attempts: number, now: Date) {
  let status: TodoReminderStatus = "failed";
  let nextAttemptAt: Date | null = null;
  if (statusCode !== null && statusCode >= 200 && statusCode < 300) status = "sent";
  // A push broker can explicitly reject work while throttled or unavailable.
  if ((statusCode === 429 || statusCode === 503) && attempts < MAX_ATTEMPTS) {
    status = "retry";
    nextAttemptAt = new Date(+now + 60_000 * 2 ** (attempts - 1));
  }
  return { status, nextAttemptAt };
}

const table = (name: string) => Prisma.raw(qualifiedTableName(todoDatabaseSchema, name));

// Keep the cached lookup and claims on the same eligibility rules. In
// particular, reminders without an eligible device must not wake the DB.
function eligibleTargets(oldest: Date) {
  return Prisma.sql`
    FROM ${table("Task")} t
    JOIN ${table("List")} l ON l.id = t."listId"
    JOIN ${table("TodoPushSubscription")} s ON s."userId" = t."reminderUserId"
    LEFT JOIN ${table("ListMember")} m ON m."listId" = l.id AND m."userId" = s."userId"
    LEFT JOIN ${table("TodoReminderDelivery")} d
      ON d."taskId" = t.id AND d."reminderAt" = t."reminderAt" AND d."deviceId" = s.id
    WHERE t."reminderAt" >= ${oldest}
      AND s."createdAt" <= t."reminderAt" AND NOT t."isCompleted" AND t.title <> ''
      AND (l."ownerId" = s."userId" OR (l.kind = 'CUSTOM' AND m.id IS NOT NULL))
  `;
}

export async function readNextTodoReminder() {
  const checkedAt = Date.now();
  const [{ dueAt }] = await prisma.$queryRaw<Array<{ dueAt: Date | null }>>`
    SELECT MIN(CASE WHEN d.status = 'retry' THEN d."nextAttemptAt" ELSE t."reminderAt" END) AS "dueAt"
    ${eligibleTargets(new Date(checkedAt - MAX_AGE))}
    AND (d."taskId" IS NULL OR d.status = 'retry')
  `;
  return { checkedAt, dueAt: dueAt?.getTime() ?? null };
}

async function claimTargets(now: Date, oldest: Date) {
  const delivery = table("TodoReminderDelivery");
  // One atomic statement claims the due device deliveries. If overlapping
  // callers select the same target, the conflict clause lets only one claim it.
  return prisma.$queryRaw<Array<Target & { attempts: number }>>`
    WITH due AS (
      SELECT t.id AS "taskId", t."reminderAt", s.id AS "deviceId"
      ${eligibleTargets(oldest)}
      AND t."reminderAt" <= ${now}
      AND (d."taskId" IS NULL OR (d.status = 'retry' AND d."nextAttemptAt" <= ${now}))
      ORDER BY t."reminderAt", t.id, s.id LIMIT ${BATCH_SIZE}
      FOR UPDATE OF t SKIP LOCKED
    ),
    claimed AS (
      INSERT INTO ${delivery} AS d ("taskId", "reminderAt", "deviceId", status, attempts)
      SELECT "taskId", "reminderAt", "deviceId", 'claimed', 1 FROM due
      ON CONFLICT ("taskId", "reminderAt", "deviceId") DO UPDATE
        SET status = 'claimed', attempts = d.attempts + 1, "nextAttemptAt" = NULL
        WHERE d.status = 'retry' AND d."nextAttemptAt" <= ${now}
      RETURNING "taskId", "reminderAt", "deviceId", attempts
    )
    SELECT claimed.*, s."userId" FROM claimed JOIN ${table("TodoPushSubscription")} s ON s.id = claimed."deviceId"
  `;
}

async function deliver(target: Target & { attempts: number }, send: PushSender) {
  const { userId, attempts, ...key } = target;
  // The committed claim is terminal if this worker dies after attempting
  // a send. Web Push does not offer a provider-side idempotency key.
  const result = await prisma.$transaction(async (tx) => {
    const done = (status: TodoReminderStatus, nextAttemptAt: Date | null = null) =>
      tx.todoReminderDelivery.update({ where: { taskId_reminderAt_deviceId: key }, data: { status, nextAttemptAt } });

    // Task, membership and subscription locks order a send with edits,
    // removal from a shared list and device opt-out.
    const [task] = await tx.$queryRaw<Array<{ title: string; listId: string }>>`
      SELECT title, "listId" FROM ${table("Task")}
      WHERE id = ${key.taskId} AND "reminderAt" = ${key.reminderAt} AND "reminderUserId" = ${userId}
        AND NOT "isCompleted" AND title <> '' FOR SHARE
    `;
    if (!task) return done("skipped");
    const list = await tx.list.findUnique({ where: { id: task.listId }, select: { ownerId: true, kind: true } });
    if (list?.ownerId !== userId) {
      if (list?.kind !== "CUSTOM") return done("skipped");
      const members = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id FROM ${table("ListMember")} WHERE "listId" = ${task.listId} AND "userId" = ${userId} FOR SHARE
      `;
      if (!members.length) return done("skipped");
    }
    const [device] = await tx.$queryRaw<Array<{ endpoint: string; p256dh: string; auth: string }>>`
      SELECT endpoint, p256dh, auth FROM ${table("TodoPushSubscription")}
      WHERE id = ${key.deviceId} AND "userId" = ${userId} FOR SHARE
    `;
    if (!device) return done("skipped");
    const preference = await tx.todoProfile.findUnique({
      where: { id: userId }, select: { showTaskTextInNotifications: true },
    });
    const statusCode = await send(device, {
      title: "Reminder",
      ...(preference?.showTaskTextInNotifications && { body: Array.from(task.title).slice(0, 180).join("") }),
      url: `/?task=${encodeURIComponent(key.taskId)}`,
      tag: createHash("sha256").update(JSON.stringify([key.taskId, key.reminderAt])).digest("base64url").slice(0, 32),
    });
    const { status, nextAttemptAt } = pushOutcome(statusCode, attempts, new Date());
    const delivery = await done(status, nextAttemptAt);
    return { ...delivery, expiredDevice: statusCode === 404 || statusCode === 410 ? device : null };
  }, { timeout: 10_000 });
  if ("expiredDevice" in result && result.expiredDevice) {
    await prisma.todoPushSubscription.deleteMany({ where: { id: key.deviceId, ...result.expiredDevice } });
  }
  return result;
}

export async function dispatchTodoReminders(send = sendTodoPush, now = new Date()) {
  const oldest = new Date(+now - MAX_AGE);
  const deadline = performance.now() + DISPATCH_BUDGET_MS;
  const counts = { claimed: 0, sent: 0, retry: 0, failed: 0, skipped: 0 };
  // Claim only one group at a time so each committed claim can start
  // delivery immediately, including the last batch before the deadline.
  while (performance.now() < deadline) {
    const claims = await claimTargets(now, oldest);
    if (!claims.length) break;
    counts.claimed += claims.length;
    const results = await Promise.allSettled(claims.map((target) => deliver(target, send)));
    for (const result of results) {
      if (result.status === "rejected") {
        // Do not log subscription data or task text.
        console.error("Could not finalize a claimed Todo reminder.");
        counts.failed++;
      } else if (result.value.status !== "claimed") {
        counts[result.value.status]++;
      }
    }
  }
  await prisma.todoReminderDelivery.deleteMany({ where: { reminderAt: { lt: new Date(+oldest - MAX_AGE) } } });
  return counts;
}
