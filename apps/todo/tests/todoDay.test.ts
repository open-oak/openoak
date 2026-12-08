import { describe, expect, it } from "vitest";
import { getTaskDueDay, getTodoDay, normalizeTodoTimeZone } from "@/lib/todo-day";

describe("Todo local day boundaries", () => {
  it.each([undefined, "", "+05:30", "Mars/Olympus", 42])("falls back to UTC for %j", (zone) => {
    expect(normalizeTodoTimeZone(zone)).toBe("UTC");
  });

  it("uses the viewer's day on either side of local midnight", () => {
    const zone = "America/Los_Angeles";
    const due = new Date("2026-01-02T18:00:00Z");
    expect(getTaskDueDay(due, zone, new Date("2026-01-02T07:59:59.999Z"))).toBe("tomorrow");
    expect(getTaskDueDay(due, zone, new Date("2026-01-02T08:00:00Z"))).toBe("today");
    expect(getTaskDueDay(due, zone, new Date("2026-01-03T08:00:00Z"))).toBe("overdue");
  });

  it.each([
    ["2026-03-08T17:00:00Z", "2026-03-08T05:00:00.000Z", "2026-03-09T04:00:00.000Z"],
    ["2026-11-01T17:00:00Z", "2026-11-01T04:00:00.000Z", "2026-11-02T05:00:00.000Z"],
  ])("follows local DST boundaries at %s", (now, start, end) => {
    const zone = "America/New_York";
    const { todayStart, tomorrowStart } = getTodoDay(zone, new Date(now));
    expect(todayStart.toISOString()).toBe(start);
    expect(tomorrowStart.toISOString()).toBe(end);
    expect(getTaskDueDay(new Date(tomorrowStart.getTime() - 1), zone, new Date(now))).toBe("today");
    expect(getTaskDueDay(tomorrowStart, zone, new Date(now))).toBe("tomorrow");
  });
});
