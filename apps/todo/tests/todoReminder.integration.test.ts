import { randomBytes } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { generateVAPIDKeys } from "web-push";
import { sendTodoPush } from "@/lib/todo-web-push";
import { prisma } from "@/lib/prisma";
import { moveTaskToTrash } from "@/lib/task-recovery";
import { removeListMemberForOwner } from "@/lib/todo-sharing-service";
import { dispatchTodoReminders } from "@/lib/todo-reminder-dispatch";
import { enableDeviceNotifications, disableDeviceNotifications, sendTestNotification } from "@/app/notification-actions";
import { POST } from "@/app/api/reminders/dispatch/route";
import { setTaskReminder, toggleTask } from "@/app/actions";

const viewer = vi.hoisted(() => ({ id: "reminder-owner", timeZone: "Europe/Amsterdam", showTaskTextInNotifications: false }));
vi.mock("@/lib/auth", () => ({ ensureTodoProfile: async () => viewer }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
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
const request = (value?: string) => new Request("https://todo.example.test/api/reminders/dispatch", {
  method: "POST",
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
    vi.unstubAllEnvs();
    await prisma.todoReminderDelivery.deleteMany({ where: { taskId } });
    await prisma.todoProfile.deleteMany({ where: { id: { in: [ownerId, editorId] } } });
  });

  it("sends once per device across concurrent calls and hides task text by default", async () => {
    await addDevice(ownerId, "second");
    const results = await Promise.all([POST(request(secret)), POST(request(secret))]);
    expect(results.map(({ status }) => status)).toEqual([200, 200]);
    const counts = await Promise.all(results.map((response) => response.json()));
    expect(counts.reduce((total, result) => total + result.sent, 0)).toBe(2);
    expect(vi.mocked(sendTodoPush)).toHaveBeenCalledTimes(2);
    const calls = vi.mocked(sendTodoPush).mock.calls;
    expect(new Set(calls.map(([device]) => device.endpoint)).size).toBe(2);
    for (const [, payload] of calls) {
      expect(payload).toMatchObject({ title: "Reminder", url: `/?task=${taskId}` });
      expect(payload).not.toHaveProperty("body");
    }

    expect(await (await POST(request(secret))).json()).toMatchObject({ claimed: 0 });
    expect(await prisma.todoReminderDelivery.count({ where: { taskId, status: "sent" } })).toBe(2);
  });

  it("retries only the device that explicitly rejected the alert", async () => {
    const throttled = await addDevice(ownerId, "throttled");
    vi.mocked(sendTodoPush).mockImplementation(async (device) =>
      device.endpoint === throttled ? 429 : 201);
    expect(await dispatchTodoReminders()).toMatchObject({ sent: 1, retry: 1 });
    vi.mocked(sendTodoPush).mockClear().mockResolvedValue(201);
    expect(await dispatchTodoReminders(sendTodoPush, new Date(Date.now() + 61_000))).toMatchObject({ sent: 1 });
    expect(sendTodoPush).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ endpoint: throttled }), expect.anything());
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
    vi.stubEnv("REMINDER_DISPATCH_SECRET", "");
    expect((await POST(request(secret))).status).toBe(401);
    expect(sendTodoPush).not.toHaveBeenCalled();
  });
});
