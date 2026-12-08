import { createECDH, createHash, ECDH } from "node:crypto";
import { sendNotification, WebPushError } from "web-push";

export function reminderVapid() {
  const { VAPID_SUBJECT: subject, VAPID_PUBLIC_KEY: publicKey, VAPID_PRIVATE_KEY: privateKey } = process.env;
  if (!subject || !validKey(publicKey, 65) || !validKey(privateKey, 32)) return null;
  try {
    const { protocol } = new URL(subject);
    if (protocol !== "mailto:" && protocol !== "https:") return null;
    const pair = createECDH("prime256v1");
    pair.setPrivateKey(Buffer.from(privateKey, "base64url"));
    if (!pair.getPublicKey().equals(Buffer.from(publicKey, "base64url"))) return null;
    return { subject, publicKey, privateKey };
  } catch {
    return null;
  }
}

function allowedEndpoint(value: unknown): value is string {
  if (typeof value !== "string" || value.length > 2000) return false;
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.port || url.username || url.password || url.hash) return false;
    const { hostname, pathname } = url;
    // Allow browser push brokers only. The server must never fetch an arbitrary URL.
    return (hostname === "fcm.googleapis.com" && pathname.startsWith("/fcm/send/"))
      || (hostname === "updates.push.services.mozilla.com" && pathname.startsWith("/wpush/"))
      || (hostname.endsWith(".push.apple.com") && pathname.startsWith("/"))
      || (hostname.endsWith(".notify.windows.com") && pathname.startsWith("/"));
  } catch {
    return false;
  }
}

function validKey(value: unknown, length: number): value is string {
  return typeof value === "string" && value.length <= 88 && /^[A-Za-z0-9_-]+$/.test(value)
    && Buffer.from(value, "base64url").length === length;
}

export function parsePushSubscription(value: unknown) {
  const input = value as { endpoint?: unknown; keys?: { auth?: unknown; p256dh?: unknown } } | null;
  if (!allowedEndpoint(input?.endpoint) || !validKey(input?.keys?.auth, 16) || !validKey(input?.keys?.p256dh, 65)) return null;
  try {
    ECDH.convertKey(Buffer.from(input.keys.p256dh, "base64url"), "prime256v1");
  } catch {
    return null;
  }
  return { endpoint: input.endpoint, p256dh: input.keys.p256dh, auth: input.keys.auth };
}

export function pushDeviceId(userId: string, endpoint: string) {
  return createHash("sha256").update(JSON.stringify([userId, endpoint])).digest("hex");
}

export type PushDevice = NonNullable<ReturnType<typeof parsePushSubscription>>;
export type ReminderPayload = { title: string; body?: string; url: string; tag?: string };
export type PushSender = (device: PushDevice, payload: ReminderPayload) => Promise<number | null>;

export const sendTodoPush: PushSender = async ({ endpoint, ...keys }, payload) => {
  const vapidDetails = reminderVapid();
  if (!vapidDetails || !allowedEndpoint(endpoint)) return null;
  try {
    const result = await sendNotification({ endpoint, keys }, JSON.stringify(payload), {
      vapidDetails, TTL: 300, urgency: "high", timeout: 3500,
    });
    return result.statusCode;
  } catch (error) {
    // Network failures have an unknown outcome. Never retry them.
    return error instanceof WebPushError ? error.statusCode : null;
  }
};
