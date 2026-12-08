import { describe, expect, it } from "vitest";
import { getMyDayDates, getPlannedBoundaries, getPlannedGroup, getTaskDueDay, getTodoDay, normalizeTodoTimeZone } from "@/lib/todo-day";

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

describe("My Day calendar plans", () => {
  it("advances at local midnight and preserves the tomorrow date across DST", () => {
    const zone = "America/New_York";
    const before = getMyDayDates(zone, new Date("2026-03-09T03:59:59.999Z"));
    const after = getMyDayDates(zone, new Date("2026-03-09T04:00:00Z"));
    expect(before.today).toEqual(new Date("2026-03-08"));
    expect(after.today).toEqual(before.tomorrow);
    expect(after.tomorrow).toEqual(new Date("2026-03-10"));
  });

  it("uses the current device zone after travel while retaining the stored calendar date", () => {
    const now = new Date("2026-12-08T23:30:00Z");
    const plan = getMyDayDates("America/Los_Angeles", now).today;
    expect(plan).toEqual(new Date("2026-12-08"));
    expect(getMyDayDates("Asia/Tokyo", now).today).toEqual(new Date("2026-12-09"));
    expect(getMyDayDates("America/Los_Angeles", now).today).toEqual(plan);
  });

  it("keeps tomorrow separate when it falls in the next week", () => {
    const dates = getPlannedBoundaries("Europe/Amsterdam", new Date("2026-12-06T15:00:00Z"));
    expect(getPlannedGroup(new Date("2026-12-06T23:00:00Z"), dates)).toBe("Tomorrow");
    expect(getPlannedGroup(new Date("2026-12-07T23:00:00Z"), dates)).toBe("Later");
  });
});
