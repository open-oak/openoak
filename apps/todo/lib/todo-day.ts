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
