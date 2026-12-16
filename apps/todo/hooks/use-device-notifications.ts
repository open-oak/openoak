"use client";

import { useEffect, useState, useTransition } from "react";
import {
  disableDeviceNotifications, enableDeviceNotifications, getNotificationSettings,
} from "@/app/notification-actions";

export type NotificationSettings = Awaited<ReturnType<typeof getNotificationSettings>>;

function keyBytes(key: string) {
  return Uint8Array.from(atob(key.replace(/-/g, "+").replace(/_/g, "/")), (char) => char.charCodeAt(0));
}

function sameApplicationKey(subscription: PushSubscription, key: Uint8Array) {
  const buffer = subscription.options.applicationServerKey;
  if (!buffer) return false;
  const bytes = new Uint8Array(buffer);
  return bytes.length === key.length && bytes.every((value, index) => value === key[index]);
}

/** Reads and changes Web Push state for this device. Shared by Settings and the reminder editor. */
export function useDeviceNotifications() {
  const [settings, setSettings] = useState<NotificationSettings | null>(null);
  const [registration, setRegistration] = useState<ServiceWorkerRegistration>();
  const [subscription, setSubscription] = useState<PushSubscription | null>(null);
  const [permission, setPermission] = useState<NotificationPermission | "unavailable">("unavailable");
  const [installHint, setInstallHint] = useState(false);
  const [status, setStatus] = useState("");
  const [pending, startTransition] = useTransition();

  useEffect(() => {
    let active = true;
    async function readSettings() {
      const ios = /iPad|iPhone|iPod/.test(navigator.userAgent)
        || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
      const standalone = matchMedia("(display-mode: standalone)").matches
        || (navigator as Navigator & { standalone?: boolean }).standalone;
      const hint = ios && !standalone;
      const supported = !hint && "Notification" in window && "PushManager" in window && "serviceWorker" in navigator;
      const worker = supported ? await navigator.serviceWorker.getRegistration() : undefined;
      const current = worker?.active ? await worker.pushManager.getSubscription() : null;
      const snapshot = await getNotificationSettings(current?.endpoint);
      if (!active) return;
      setInstallHint(hint);
      setPermission(supported ? Notification.permission : "unavailable");
      setRegistration(worker?.active ? worker : undefined);
      setSubscription(current);
      setSettings(snapshot);
    }
    void readSettings().catch(() => { if (active) setStatus("Could not load notification settings."); });
    return () => { active = false; };
  }, []);

  // Call only from a click handler: browsers ignore permission requests without a user gesture.
  function enable() {
    if (!settings?.publicKey || !registration) return;
    const applicationServerKey = keyBytes(settings.publicKey);
    startTransition(async () => {
      setStatus("");
      try {
        const result = await Notification.requestPermission();
        setPermission(result);
        if (result !== "granted") return;
        let current = await registration.pushManager.getSubscription();
        if (current && !sameApplicationKey(current, applicationServerKey)) {
          await disableDeviceNotifications(current.endpoint);
          await current.unsubscribe();
          current = null;
        }
        current ??= await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey });
        const saved = await enableDeviceNotifications(current.toJSON());
        setSubscription(current);
        setSettings({ ...settings, enabled: !saved.error });
        setStatus(saved.error ?? "Notifications are on for this device.");
      } catch {
        setStatus("Could not turn on notifications on this device.");
      }
    });
  }

  function disable() {
    if (!subscription || !settings) return;
    startTransition(async () => {
      try {
        await disableDeviceNotifications(subscription.endpoint);
        setSettings({ ...settings, enabled: false });
        await subscription.unsubscribe();
        setSubscription(null);
        setStatus("Notifications are off for this device.");
      } catch {
        setStatus("Could not turn off notifications on this device.");
      }
    });
  }

  return {
    settings, setSettings, registration, subscription, permission, installHint,
    status, setStatus, pending, startTransition, enable, disable,
  };
}
