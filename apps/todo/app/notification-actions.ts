"use server";

import { ensureTodoProfile } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { invalidateTodoReminderCache } from "@/lib/todo-reminder-cache";
import { parsePushSubscription, pushDeviceId, reminderVapid, sendTodoPush } from "@/lib/todo-web-push";

export async function getNotificationSettings(endpoint?: string) {
  const user = await ensureTodoProfile();
  const device = typeof endpoint === "string" && endpoint.length <= 2000
    ? await prisma.todoPushSubscription.findUnique({ where: { id: pushDeviceId(user.id, endpoint) }, select: { id: true } })
    : null;
  return { publicKey: reminderVapid()?.publicKey ?? null, enabled: Boolean(device), showTaskText: user.showTaskTextInNotifications };
}

export async function enableDeviceNotifications(value: unknown) {
  const user = await ensureTodoProfile();
  const device = parsePushSubscription(value);
  if (!device || !reminderVapid()) return { error: "Notifications are unavailable" };
  const id = pushDeviceId(user.id, device.endpoint);
  await prisma.todoPushSubscription.upsert({
    where: { endpoint: device.endpoint },
    update: { ...device, id, userId: user.id },
    create: { ...device, id, userId: user.id },
  });
  invalidateTodoReminderCache();
  return { enabled: true };
}

export async function disableDeviceNotifications(endpoint: string) {
  const user = await ensureTodoProfile();
  if (typeof endpoint !== "string" || endpoint.length > 2000) return;
  await prisma.todoPushSubscription.deleteMany({ where: { id: pushDeviceId(user.id, endpoint), userId: user.id } });
}

export async function setNotificationTaskText(show: boolean) {
  const user = await ensureTodoProfile();
  if (typeof show !== "boolean") return;
  await prisma.todoProfile.update({ where: { id: user.id }, data: { showTaskTextInNotifications: show } });
}

export async function sendTestNotification(endpoint: string) {
  const user = await ensureTodoProfile();
  if (typeof endpoint !== "string" || endpoint.length > 2000) return { error: "Turn on notifications first" };
  const device = await prisma.todoPushSubscription.findUnique({ where: { id: pushDeviceId(user.id, endpoint) } });
  if (!device) return { error: "Turn on notifications first", disabled: true };
  const code = await sendTodoPush(device, { title: "Test notification", body: "OpenTodo notifications are on.", url: "/" });
  if (code === 404 || code === 410) {
    await prisma.todoPushSubscription.deleteMany({ where: { id: device.id, p256dh: device.p256dh, auth: device.auth } });
    return { error: "This device subscription expired", disabled: true };
  }
  if (code === null || code < 200 || code >= 300) return { error: "Could not send the test notification" };
  return { sent: true };
}
