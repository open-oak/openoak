"use client";

import {
  sendTestNotification, setNotificationTaskText,
} from "@/app/notification-actions";
import { Button } from "@openoak/shared/ui/button";
import { useDeviceNotifications } from "@/hooks/use-device-notifications";

export function NotificationsPanel() {
  const {
    settings, setSettings, registration, subscription, permission, installHint,
    status, setStatus, pending, startTransition, enable, disable,
  } = useDeviceNotifications();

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
