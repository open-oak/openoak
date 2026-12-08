import { TZDate } from "@date-fns/tz";
import { addDays } from "date-fns/addDays";
import { startOfDay } from "date-fns/startOfDay";

export const UTC = "UTC";

export function getDeviceTimeZone() {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || UTC;
}

export function normalizeTodoTimeZone(value: unknown): string {
  // Intl also accepts numeric offsets in some runtimes. Require a named zone
  // so that calendar rules can follow changes in local offset.
  if (typeof value !== "string" || value.length > 255 || !/^[a-z]/i.test(value)) return UTC;
  try {
    return new Intl.DateTimeFormat("en-US", { timeZone: value }).resolvedOptions().timeZone || UTC;
  } catch {
    return UTC;
  }
}

/**
 * Todo's day boundaries follow the viewer's time zone, with UTC as a fallback.
 * Share this rule for date filters, My Day, Planned and repeats. Use calendar
 * arithmetic because a local day can be shorter or longer than 24 hours.
 */
export function getTodoDay(zone: unknown, now = new Date()) {
  const timeZone = normalizeTodoTimeZone(zone);
  const today = startOfDay(new TZDate(now, timeZone));
  return {
    todayStart: new Date(today),
    tomorrowStart: new Date(startOfDay(addDays(today, 1))),
    timeZone,
  };
}

export function getTaskDueDay(due: Date, zone: unknown, now = new Date()) {
  const { todayStart, tomorrowStart, timeZone } = getTodoDay(zone, now);
  if (due < todayStart) return "overdue";
  if (due < tomorrowStart) return "today";
  const dueStart = startOfDay(new TZDate(due, timeZone));
  if (dueStart.getTime() === tomorrowStart.getTime()) return "tomorrow";
  return "later";
}

// A My Day plan stores a local calendar date in PostgreSQL. Prisma represents
// that date as midnight UTC, regardless of the zone used to choose the date.
export function getMyDayDates(zone: unknown, now = new Date()) {
  const { todayStart, tomorrowStart, timeZone } = getTodoDay(zone, now);
  const localDate = (instant: Date) => {
    const local = new TZDate(instant, timeZone);
    return new Date(Date.UTC(local.getFullYear(), local.getMonth(), local.getDate()));
  };
  return { today: localDate(todayStart), tomorrow: localDate(tomorrowStart) };
}

export const PLANNED_GROUPS = ["Overdue", "Today", "Tomorrow", "This week", "Later"] as const;
export type PlannedGroup = typeof PLANNED_GROUPS[number];

export function getPlannedBoundaries(zone: unknown, now = new Date()) {
  const { todayStart, tomorrowStart, timeZone } = getTodoDay(zone, now);
  const localToday = new TZDate(todayStart, timeZone);
  const daysUntilMonday = 7 - (localToday.getDay() + 6) % 7;
  return {
    todayStart,
    tomorrowStart,
    afterTomorrow: new Date(startOfDay(addDays(localToday, 2))),
    nextWeek: new Date(startOfDay(addDays(localToday, daysUntilMonday))),
    recentStart: new Date(startOfDay(addDays(localToday, -6))),
  };
}

export function getPlannedGroup(due: Date, boundaries: ReturnType<typeof getPlannedBoundaries>): PlannedGroup {
  if (due < boundaries.todayStart) return "Overdue";
  if (due < boundaries.tomorrowStart) return "Today";
  if (due < boundaries.afterTomorrow) return "Tomorrow";
  if (due < boundaries.nextWeek) return "This week";
  return "Later";
}
