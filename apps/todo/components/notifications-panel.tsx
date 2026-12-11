"use client";

import { useEffect, useState, useTransition } from "react";
import {
  disableDeviceNotifications, enableDeviceNotifications, getNotificationSettings,
  sendTestNotification, setNotificationTaskText,
} from "@/app/notification-actions";
import { Button } from "@openoak/shared/ui/button";

function keyBytes(key: string) {
  return Uint8Array.from(atob(key.replace(/-/g, "+").replace(/_/g, "/")), (char) => char.charCodeAt(0));
}

function sameApplicationKey(subscription: PushSubscription, key: Uint8Array) {
  const buffer = subscription.options.applicationServerKey;
  if (!buffer) return false;
  const bytes = new Uint8Array(buffer);
  return bytes.length === key.length && bytes.every((value, index) => value === key[index]);
}

export function NotificationsPanel() {
  const [settings, setSettings] = useState<Awaited<ReturnType<typeof getNotificationSettings>> | null>(null);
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

  function test() {
    if (!subscription || !settings) return;
    startTransition(async () => {
      try {
        const result = await sendTestNotification(subscription.endpoint);
        if (result.disabled) setSettings({ ...settings, enabled: false });
        setStatus(result.error ?? "Test notification sent.");
      } catch {
        setStatus("Could not send the test notification.");
      }
    });
  }

  function showTaskText(show: boolean) {
    if (!settings) return;
    startTransition(async () => {
      try {
        await setNotificationTaskText(show);
        setSettings({ ...settings, showTaskText: show });
        setStatus("");
      } catch {
        setStatus("Could not save your notification preference.");
      }
    });
  }

  const permissionLabel = { default: "Not requested", denied: "Blocked", granted: "Allowed", unavailable: "Unavailable" }[permission];

  return (
    <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-5 text-sm">
      {installHint && <p>On iPhone or iPad, use Share, then Add to Home Screen. Open OpenTodo from the Home Screen to turn on notifications.</p>}
      <p>Browser permission: {permissionLabel}</p>
      {permission === "denied" && <p>Allow notifications in your browser settings, then reopen this panel.</p>}
      {settings && !settings.publicKey && <p>This OpenTodo instance has not configured notifications.</p>}
      {settings?.publicKey && permission !== "unavailable" && !registration && <p>Reload OpenTodo to finish starting notifications.</p>}
      {settings && (
        <>
          <div className="flex flex-wrap gap-2">
            {settings.enabled ? (
              <>
                <Button size="sm" onClick={test} disabled={pending || permission !== "granted" || !settings.publicKey}>Send test notification</Button>
                <Button size="sm" variant="outline" onClick={disable} disabled={pending}>Turn off on this device</Button>
              </>
            ) : (
              <Button size="sm" onClick={enable} disabled={pending || !settings.publicKey || !registration || permission === "denied"}>Turn on notifications</Button>
            )}
          </div>
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={settings.showTaskText} disabled={pending}
              onChange={(event) => showTaskText(event.target.checked)} />
            Show task text in notifications
          </label>
        </>
      )}
      <p role="status" className="text-muted-foreground">{status}</p>
    </div>
  );
}
