import { randomBytes } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { generateVAPIDKeys } from "web-push";
import { sendTodoPush } from "@/lib/todo-web-push";
import { prisma } from "@/lib/prisma";
import { moveTaskToTrash } from "@/lib/task-recovery";
import { removeListMemberForOwner } from "@/lib/todo-sharing-service";
import { dispatchTodoReminders } from "@/lib/todo-reminder-dispatch";
import { enableDeviceNotifications, disableDeviceNotifications, sendTestNotification } from "@/app/notification-actions";
import { POST, PUT } from "@/app/api/reminders/dispatch/route";
import { bulkCompleteTasks, restoreDeletedTask, setTaskReminder, skipTaskOccurrence, toggleTask } from "@/app/actions";

import { parseTodoArchive } from "@/lib/todo-archive";
import { applyTodoRestore } from "@/lib/todo-restore";
import { todoUpdateTask } from "@/lib/mcp";

const nextDue = vi.hoisted(() => ({ value: undefined as { checkedAt: number; dueAt: number | null } | undefined }));
const viewer = vi.hoisted(() => ({ id: "reminder-owner", timeZone: "Europe/Amsterdam", showTaskTextInNotifications: false }));
vi.mock("@/lib/auth", () => ({ ensureTodoProfile: async () => viewer }));
vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
  unstable_cache: (read: () => Promise<NonNullable<typeof nextDue.value>>) =>
    async () => nextDue.value ?? (nextDue.value = await read()),
  revalidateTag: vi.fn(() => { nextDue.value = undefined; }),
}));
vi.mock("@/lib/todo-web-push", async (importActual) => ({
  ...await importActual<typeof import("@/lib/todo-web-push")>(),
  sendTodoPush: vi.fn(async () => 201),
}));

const ownerId = "reminder-owner";
const editorId = "reminder-editor";
const listId = "reminder-list";
const taskId = "reminder-task";
const now = new Date();
const reminderAt = new Date(+now - 60_000);
const keys = generateVAPIDKeys();
const secret = randomBytes(32).toString("hex");
const request = (value?: string, method = "POST") => new Request("https://todo.example.test/api/reminders/dispatch", {
  method,
  headers: value ? { authorization: `Bearer ${value}` } : undefined,
});

async function addDevice(userId: string, suffix: string) {
  viewer.id = userId;
  const endpoint = `https://fcm.googleapis.com/fcm/send/${suffix}`;
  expect(await enableDeviceNotifications({ endpoint, keys: { p256dh: keys.publicKey, auth: randomBytes(16).toString("base64url") } }))
    .toMatchObject({ enabled: true });
  await prisma.todoPushSubscription.update({ where: { endpoint }, data: { createdAt: new Date(+reminderAt - 60_000) } });
  return endpoint;
}

describe.runIf(Boolean(process.env.TODO_INTEGRATION_DATABASE_URL))("Todo reminder dispatch with PostgreSQL", () => {
  beforeEach(async () => {
    nextDue.value = undefined;
    vi.stubEnv("VAPID_PUBLIC_KEY", keys.publicKey);
    vi.stubEnv("VAPID_PRIVATE_KEY", keys.privateKey);
    vi.stubEnv("VAPID_SUBJECT", "mailto:test@example.test");
    vi.stubEnv("REMINDER_DISPATCH_SECRET", secret);
    vi.mocked(sendTodoPush).mockReset().mockResolvedValue(201);
    viewer.id = ownerId;
    await prisma.todoProfile.createMany({ data: [{ id: ownerId }, { id: editorId }] });
    await prisma.list.create({ data: { id: listId, name: "Shared", ownerId, members: { create: { userId: editorId } } } });
    await prisma.task.create({ data: {
      id: taskId, title: "Private task text", listId, createdById: ownerId,
      reminderAt, reminderZone: "Europe/Amsterdam", reminderTime: "09:00", reminderUserId: ownerId,
    } });
    await addDevice(ownerId, "owner");
  });

  afterEach(async () => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    await prisma.todoReminderDelivery.deleteMany();
    await prisma.todoProfile.deleteMany({ where: { id: { in: [ownerId, editorId] } } });
  });

  it("sends once per device across concurrent calls and hides task text by default", async () => {
    await addDevice(ownerId, "second");
    const results = await Promise.all([POST(request(secret)), POST(request(secret))]);
    expect(results.map(({ status }) => status)).toEqual([200, 200]);
    const counts = await Promise.all(results.map((response) => response.json()));
    expect(counts.reduce((total, result) => total + (result.sent ?? 0), 0)).toBe(2);
    expect(vi.mocked(sendTodoPush)).toHaveBeenCalledTimes(2);
    const calls = vi.mocked(sendTodoPush).mock.calls;
    expect(new Set(calls.map(([device]) => device.endpoint)).size).toBe(2);
    for (const [, payload] of calls) {
      expect(payload).toMatchObject({ title: "Reminder", url: `/?task=${taskId}` });
      expect(payload).not.toHaveProperty("body");
    }

    expect(await (await POST(request(secret))).json()).toEqual({ skipped: "not-due" });
    expect(await prisma.todoReminderDelivery.count({ where: { taskId, status: "sent" } })).toBe(2);
  });

  it.each(["future", "none"])("uses a cached %s schedule with zero DB queries", async (schedule) => {
    await prisma.task.update({
      where: { id: taskId },
      data: { reminderAt: schedule === "future" ? new Date(+now + 600_000) : reminderAt, isCompleted: schedule === "none" },
    });
    const query = vi.spyOn(prisma, "$queryRaw");
    const transaction = vi.spyOn(prisma, "$transaction");
    const cleanup = vi.spyOn(prisma.todoReminderDelivery, "deleteMany");
    expect(await (await POST(request(secret))).json()).toEqual({ skipped: "not-due" });
    expect(query).toHaveBeenCalledTimes(1);
    query.mockClear();

    expect(await (await POST(request(secret))).json()).toEqual({ skipped: "not-due" });
    expect(query).not.toHaveBeenCalled();
    expect(transaction).not.toHaveBeenCalled();
    expect(cleanup).not.toHaveBeenCalled();
  });

  it("checks PostgreSQL if the cache serves an hour-old result", async () => {
    nextDue.value = { checkedAt: Date.now() - 3_600_000, dueAt: null };
    expect(await (await POST(request(secret))).json()).toMatchObject({ sent: 1 });
  });

  it("drains 60 due device deliveries in one call", async () => {
    await prisma.todoPushSubscription.createMany({
      data: Array.from({ length: 59 }, (_, i) => ({
        id: `device-${i}`, userId: ownerId, endpoint: `https://fcm.googleapis.com/fcm/send/${i}`,
        p256dh: keys.publicKey, auth: "test", createdAt: new Date(+reminderAt - 60_000),
      })),
    });
    expect(await (await POST(request(secret))).json()).toMatchObject({ claimed: 60, sent: 60 });
    expect(sendTodoPush).toHaveBeenCalledTimes(60);
    expect(await prisma.todoReminderDelivery.count({ where: { status: "sent" } })).toBe(60);
  });

  it("caches a retry's next attempt and sends only the device that explicitly rejected the alert", async () => {
    const throttled = await addDevice(ownerId, "throttled");
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.mocked(sendTodoPush).mockImplementation(async (device) => device.endpoint === throttled ? 429 : 201);
    expect(await (await POST(request(secret))).json()).toMatchObject({ sent: 1, retry: 1 });
    vi.mocked(sendTodoPush).mockClear().mockResolvedValue(201);

    const { nextAttemptAt } = await prisma.todoReminderDelivery.findFirstOrThrow({ where: { status: "retry" } });
    vi.setSystemTime(+nextAttemptAt! - 1);
    expect(await (await POST(request(secret))).json()).toEqual({ skipped: "not-due" });
    expect(sendTodoPush).not.toHaveBeenCalled();
    vi.setSystemTime(nextAttemptAt!);
    expect(await (await POST(request(secret))).json()).toMatchObject({ sent: 1 });
    expect(sendTodoPush).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ endpoint: throttled }), expect.anything());
  });

  it("refreshes an empty schedule when a user sets a reminder", async () => {
    await setTaskReminder(taskId, null);
    expect(await (await POST(request(secret))).json()).toEqual({ skipped: "not-due" });
    const at = new Date(Math.ceil(Date.now() / 60_000) * 60_000 + 60_000);
    const [day, time] = at.toISOString().slice(0, 16).split("T");
    expect(await setTaskReminder(taskId, { day, time, zone: "UTC" })).toMatchObject({ reminder: { reminderAt: at } });
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(at);
    expect(await (await POST(request(secret))).json()).toMatchObject({ sent: 1 });
  });

  it("refreshes an empty schedule after a device enables notifications", async () => {
    await prisma.todoPushSubscription.deleteMany();
    const at = new Date(Date.now() + 120_000);
    await prisma.task.update({ where: { id: taskId }, data: { reminderAt: at } });
    expect(await (await POST(request(secret))).json()).toEqual({ skipped: "not-due" });

    expect(await enableDeviceNotifications({
      endpoint: "https://fcm.googleapis.com/fcm/send/new",
      keys: { p256dh: keys.publicKey, auth: randomBytes(16).toString("base64url") },
    })).toEqual({ enabled: true });
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(at);
    expect(await (await POST(request(secret))).json()).toMatchObject({ sent: 1 });
  });

  it("refreshes an empty schedule after a task is restored from Trash", async () => {
    await prisma.$transaction((tx) => moveTaskToTrash(tx, ownerId, taskId));
    expect(await (await POST(request(secret))).json()).toEqual({ skipped: "not-due" });
    const trash = await prisma.taskTrash.findFirstOrThrow({ where: { taskId } });
    expect(await restoreDeletedTask(trash.id)).toEqual({});
    expect(await (await POST(request(secret))).json()).toMatchObject({ sent: 1 });
  });

  it("refreshes an empty schedule after a native archive restore", async () => {
    await prisma.task.delete({ where: { id: taskId } });
    expect(await (await POST(request(secret))).json()).toEqual({ skipped: "not-due" });
    const dates = { createdAt: reminderAt.toISOString(), updatedAt: reminderAt.toISOString() };
    const archive = parseTodoArchive(JSON.stringify({
      format: "opentodo", version: 1, exportedAt: now.toISOString(),
      lists: [{
        id: listId, kind: "CUSTOM", name: "Restored", sortOrder: 0, ...dates,
        tasks: [{
          id: taskId, title: "Restored reminder", sortOrder: 0, isCompleted: false,
          isImportant: false, repeatAdvanced: false, subtasks: [], ...dates,
          reminder: { at: reminderAt.toISOString(), time: "09:00", timeZone: "UTC" },
        }],
      }],
    }));
    expect(await applyTodoRestore(ownerId, archive)).toMatchObject({ tasksImported: 1 });
    expect(await (await POST(request(secret))).json()).toMatchObject({ sent: 1 });
  });

  it.each(["single", "bulk", "skip", "MCP"])("refreshes an empty schedule after %s repeat advancement", async (mode) => {
    const due = new Date(+now - 86_400_000);
    const source = await prisma.task.update({ where: { id: taskId }, data: {
      dueDate: due,
      recurrence: { frequency: "daily", interval: 1, timeZone: "UTC" },
      reminderAt: new Date(+reminderAt - 86_400_000), reminderZone: "UTC",
      reminderTime: reminderAt.toISOString().slice(11, 16),
    } });
    // The device subscribed after the source reminder but before the successor.
    expect(await (await POST(request(secret))).json()).toEqual({ skipped: "not-due" });

    if (mode === "single") await toggleTask(taskId, true);
    if (mode === "bulk") await bulkCompleteTasks([taskId]);
    if (mode === "skip") await skipTaskOccurrence(taskId, due.toISOString());
    if (mode === "MCP") {
      const notifySecret = randomBytes(32).toString("hex");
      vi.stubEnv("REMINDER_INVALIDATION_SECRET", notifySecret);
      vi.stubEnv("TODO_PUBLIC_URL", "https://todo.example.test");
      const fetch = vi.fn(async (url: URL, init: RequestInit) => PUT(new Request(url, init)));
      vi.stubGlobal("fetch", fetch);
      await todoUpdateTask(ownerId, { id: taskId, expectedUpdatedAt: source.updatedAt.toISOString(), isCompleted: true });
      expect(fetch).toHaveBeenCalledExactlyOnceWith(
        new URL(request().url), expect.objectContaining({ method: "PUT", headers: { authorization: `Bearer ${notifySecret}` } }),
      );
    }
    expect(await (await POST(request(secret))).json()).toMatchObject({ sent: 1 });
  });

  it("sends a test alert only to the requesting user's saved device", async () => {
    const endpoint = "https://fcm.googleapis.com/fcm/send/owner";
    viewer.id = editorId;
    expect(await sendTestNotification(endpoint)).toMatchObject({ disabled: true });
    expect(sendTodoPush).not.toHaveBeenCalled();
    viewer.id = ownerId;
    expect(await sendTestNotification(endpoint)).toEqual({ sent: true });
    expect(sendTodoPush).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ endpoint }), expect.objectContaining({ title: "Test notification", url: "/" }),
    );
  });

  it("skips completed and trashed tasks", async () => {
    await prisma.task.update({ where: { id: taskId }, data: { isCompleted: true, completedAt: now } });
    expect(await dispatchTodoReminders()).toMatchObject({ claimed: 0 });
    expect(await prisma.$transaction((tx) => moveTaskToTrash(tx, ownerId, taskId))).toBe(true);
    expect(await prisma.taskTrash.count({ where: { taskId } })).toBe(1);
    expect(await dispatchTodoReminders()).toMatchObject({ claimed: 0 });
    expect(sendTodoPush).not.toHaveBeenCalled();
  });

  it("rechecks shared access on retry after the owner removes the recipient", async () => {
    await addDevice(editorId, "editor");
    await prisma.task.update({ where: { id: taskId }, data: { reminderUserId: editorId } });
    vi.mocked(sendTodoPush).mockResolvedValueOnce(429);
    expect(await dispatchTodoReminders()).toMatchObject({ retry: 1 });
    await removeListMemberForOwner(listId, ownerId, editorId);
    expect(await dispatchTodoReminders(sendTodoPush, new Date(Date.now() + 61_000))).toMatchObject({ claimed: 0 });
    expect(sendTodoPush).toHaveBeenCalledTimes(1);
  });

  it("removes a 410 subscription and includes task text only when allowed", async () => {
    await prisma.todoProfile.update({ where: { id: ownerId }, data: { showTaskTextInNotifications: true } });
    vi.mocked(sendTodoPush).mockResolvedValueOnce(410);
    expect(await dispatchTodoReminders()).toMatchObject({ failed: 1 });
    expect(sendTodoPush).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ body: "Private task text" }));
    expect(await prisma.todoPushSubscription.count({ where: { userId: ownerId } })).toBe(0);
  });

  it("clears pending retries and stops delivery after device opt-out", async () => {
    const endpoint = await addDevice(ownerId, "opt-out");
    await disableDeviceNotifications(endpoint);
    vi.mocked(sendTodoPush).mockResolvedValueOnce(429);
    expect(await dispatchTodoReminders()).toMatchObject({ retry: 1 });
    expect(await setTaskReminder(taskId, null)).toMatchObject({ reminder: { reminderAt: null } });
    expect(await prisma.todoReminderDelivery.count({ where: { taskId } })).toBe(0);
    expect(await dispatchTodoReminders(sendTodoPush, new Date(Date.now() + 61_000))).toMatchObject({ claimed: 0 });
    expect(sendTodoPush).toHaveBeenCalledTimes(1);
  });

  it("carries the stored zone, time and recipient to the next occurrence", async () => {
    await prisma.task.update({ where: { id: taskId }, data: {
      dueDate: new Date("2026-03-28T11:00:00Z"),
      recurrence: { frequency: "daily", interval: 1, timeZone: "Europe/Amsterdam" },
      reminderAt: new Date("2026-03-28T01:30:00Z"), reminderTime: "02:30",
    } });
    await toggleTask(taskId, true);
    expect(await prisma.task.findFirstOrThrow({ where: { listId, isCompleted: false } })).toMatchObject({
      reminderAt: new Date("2026-03-29T01:00:00Z"), reminderTime: "02:30", reminderZone: "Europe/Amsterdam", reminderUserId: ownerId,
    });
  });

  it("rejects missing and wrong secrets and stays disabled when unset", async () => {
    expect((await POST(request())).status).toBe(401);
    expect((await POST(request("wrong"))).status).toBe(401);
    expect(PUT(request(secret, "PUT")).status).toBe(401);
    vi.stubEnv("REMINDER_DISPATCH_SECRET", "");
    expect((await POST(request(secret))).status).toBe(401);
    expect(sendTodoPush).not.toHaveBeenCalled();
  });
});
