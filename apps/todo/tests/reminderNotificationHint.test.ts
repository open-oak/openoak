import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const root = resolve(__dirname, "..");
const read = (path: string) => readFileSync(resolve(root, path), "utf8");
const hook = read("hooks/use-device-notifications.ts");
const hint = read("components/reminder-notification-hint.tsx");
const control = read("components/task-reminder-control.tsx");
const panel = read("components/notifications-panel.tsx");

describe("reminder notification hint", () => {
  it("shows in the reminder editor for open tasks", () => {
    expect(control).toContain("{!completed && <ReminderNotificationHint />}");
  });

  it("asks for permission only from the Turn on button", () => {
    expect(hint).toContain("onClick={enable}");
    expect(hint).not.toContain("requestPermission");
    expect(hint).not.toContain("useEffect");
    expect(hook.match(/requestPermission/g)).toHaveLength(1);
    expect(hook.indexOf("requestPermission")).toBeGreaterThan(hook.indexOf("function enable()"));
  });

  it("covers iPhone install, blocked and unsupported devices", () => {
    expect(hint).toContain("Add to Home Screen");
    expect(hint).toContain('permission === "denied"');
    expect(hint).toContain('permission === "unavailable"');
  });

  it("shares one subscription flow with Settings", () => {
    expect(panel).toContain("useDeviceNotifications()");
    expect(panel).not.toContain("pushManager.subscribe");
  });
});
