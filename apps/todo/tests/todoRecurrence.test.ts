import { TZDate } from "@date-fns/tz";
import { describe, expect, it } from "vitest";
import { anchoredRepeat, nextRepeatDueDate, parseRepeatRule, type RepeatRule } from "@/lib/todo-recurrence";

function next(day: string, rule: RepeatRule) {
  return nextRepeatDueDate(new Date(`${day}T12:00:00Z`), rule).toISOString().slice(0, 10);
}

describe("task repeat dates", () => {
  it("uses calendar days, including across a year boundary", () => {
    expect(next("2026-12-30", { frequency: "daily", interval: 3 })).toBe("2027-01-02");
  });

  it("uses the due weekday for a weekly repeat without weekdays", () => {
    expect(next("2026-03-06", { frequency: "weekly", interval: 2 })).toBe("2026-03-20");
  });

  it("uses later weekdays in the same week and then advances by the interval", () => {
    const rule: RepeatRule = { frequency: "weekly", interval: 2, weekdays: [5, 1, 3] };
    expect(next("2026-03-02", rule)).toBe("2026-03-04");
    expect(next("2026-03-06", rule)).toBe("2026-03-16");
    expect(next("2026-03-06", { ...rule, interval: 1, weekdays: [1, 2, 3, 4, 5] })).toBe("2026-03-09");
    expect(next("2026-03-04", { ...rule, weekStartsOn: 5 })).toBe("2026-03-13");
  });

  it("clamps short months and preserves the original day for the following month", () => {
    const { dueDate, recurrence } = anchoredRepeat({ frequency: "monthly", interval: 1 }, new Date("2024-01-31T12:00:00Z"));
    const february = nextRepeatDueDate(dueDate, recurrence);
    expect(february.toISOString()).toBe("2024-02-29T12:00:00.000Z");
    expect(nextRepeatDueDate(february, recurrence).toISOString()).toBe("2024-03-31T12:00:00.000Z");
    expect(next("2025-01-31", { frequency: "monthly", interval: 3 })).toBe("2025-04-30");
  });

  it("returns to leap day in a leap year", () => {
    const rule: RepeatRule = { frequency: "yearly", interval: 1, dayOfMonth: 29 };
    expect(next("2024-02-29", rule)).toBe("2025-02-28");
    expect(next("2027-02-28", rule)).toBe("2028-02-29");
    expect(next("2024-02-29", { ...rule, interval: 2 })).toBe("2026-02-28");
  });

  it.each([
    ["Europe/Amsterdam", 2, 28, 23],
    ["Europe/Amsterdam", 9, 24, 25],
    ["America/New_York", 2, 7, 23],
    ["America/New_York", 9, 31, 25],
  ])("advances one local day across a clock change in %s", (zone, month, day, hours) => {
    const due = new TZDate(2026, month, day, 12, 0, zone);
    const later = nextRepeatDueDate(due, { frequency: "daily", interval: 1, timeZone: zone });
    expect(later.getTime() - due.getTime()).toBe(hours * 3_600_000);
    expect(new TZDate(later, zone).getHours()).toBe(12);
  });

  it("defaults the due date to today in the rule's time zone", () => {
    const { dueDate } = anchoredRepeat(
      { frequency: "daily", interval: 1, timeZone: "America/New_York" },
      null,
      new Date("2026-03-08T02:00:00Z"),
    );
    expect(dueDate.toISOString()).toBe("2026-03-07T17:00:00.000Z");
  });

  it.each([
    { frequency: "daily", interval: 0 },
    { frequency: "monthly", interval: 1.5 },
    { frequency: "relativeMonthly", interval: 1 },
    { frequency: "daily", interval: 1, weekdays: [1] },
    { frequency: "weekly", interval: 1, weekdays: [-1] },
    { frequency: "yearly", interval: 1, dayOfMonth: 32 },
  ])("rejects an invalid rule (%o)", (rule) => {
    expect(parseRepeatRule(rule)).toBeNull();
  });
});
