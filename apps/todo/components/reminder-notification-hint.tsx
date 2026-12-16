"use client";

import { Button } from "@openoak/shared/ui/button";
import { useDeviceNotifications } from "@/hooks/use-device-notifications";

/**
 * Tells the user, at the moment they set a reminder, when this device cannot
 * receive it yet. Asks for notification permission only after a click.
 */
export function ReminderNotificationHint() {
  const { settings, registration, permission, installHint, status, pending, enable } = useDeviceNotifications();

  if (!settings) return null;

  let message: string | null = null;
  let canEnable = false;
  if (installHint) {
    message = "To get reminders on iPhone or iPad, use Share, then Add to Home Screen. Open OpenTodo from the Home Screen and turn on notifications.";
  } else if (!settings.publicKey) {
    message = "This OpenTodo instance does not send reminder notifications.";
  } else if (permission === "unavailable") {
    message = "This browser cannot show reminder notifications.";
  } else if (permission === "denied") {
    message = "Notifications are blocked for OpenTodo. Allow them in your browser settings to get reminders.";
  } else if (!settings.enabled) {
    message = registration
      ? "Reminders need notifications on this device."
      : "Reload OpenTodo to finish starting notifications.";
    canEnable = Boolean(registration);
  }

  if (!message) {
    return status ? <p role="status" className="text-xs text-muted-foreground">{status}</p> : null;
  }

  return (
    <div className="space-y-2 rounded-md border border-border p-2 text-xs" data-testid="reminder-notification-hint">
      <p>{message}</p>
      {canEnable && (
        <Button size="sm" variant="outline" onClick={enable} disabled={pending}>Turn on</Button>
      )}
      {status && <p role="status" className="text-muted-foreground">{status}</p>}
    </div>
  );
}
