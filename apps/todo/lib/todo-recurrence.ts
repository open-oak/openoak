import { TZDate } from "@date-fns/tz";
import { addDays } from "date-fns/addDays";
import { getTodoDay, normalizeTodoTimeZone, UTC } from "./todo-day";

export const REPEAT_FREQUENCIES = ["daily", "weekly", "monthly", "yearly"] as const;
export const MAX_REPEAT_INTERVAL = 999;
export const WEEKDAYS = [1, 2, 3, 4, 5];

// Weekdays use JavaScript numbering (Sunday = 0). Weeks start on Monday
// unless an import supplies a different start day.
export type RepeatRule = {
  frequency: (typeof REPEAT_FREQUENCIES)[number];
  interval: number;
  weekdays?: number[];
  weekStartsOn?: number;
  dayOfMonth?: number;
  timeZone?: string;
};

function integerBetween(value: unknown, min: number, max: number): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= min && value <= max;
}

export function parseRepeatRule(value: unknown): RepeatRule | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const { frequency, interval, weekdays, weekStartsOn, dayOfMonth, timeZone, ...extra } = value as Partial<RepeatRule>;
  if (Object.keys(extra).length || !frequency || !REPEAT_FREQUENCIES.includes(frequency)
    || !integerBetween(interval, 1, MAX_REPEAT_INTERVAL)) return null;
  if (weekdays !== undefined && (frequency !== "weekly" || !Array.isArray(weekdays)
    || weekdays.length < 1 || weekdays.length > 7 || !weekdays.every((day) => integerBetween(day, 0, 6)))) return null;
  if (weekStartsOn !== undefined && (frequency !== "weekly" || !integerBetween(weekStartsOn, 0, 6))) return null;
  if (dayOfMonth !== undefined && ((frequency !== "monthly" && frequency !== "yearly")
    || !integerBetween(dayOfMonth, 1, 31))) return null;
  if (timeZone !== undefined && (typeof timeZone !== "string" || timeZone.length > 255)) return null;

  return {
    frequency,
    interval,
    ...(weekdays && { weekdays: [...new Set(weekdays)].sort((a, b) => a - b) }),
    ...(weekStartsOn !== undefined && { weekStartsOn }),
    ...(dayOfMonth !== undefined && { dayOfMonth }),
    ...(timeZone !== undefined && { timeZone: normalizeTodoTimeZone(timeZone) }),
  };
}

function localNoon(date: Date, zone: string) {
  const local = new TZDate(date, zone);
  local.setHours(12, 0, 0, 0);
  return local;
}

export function anchoredRepeat(rule: RepeatRule, dueDate: Date | null, now = new Date()) {
  const { timeZone } = getTodoDay(rule.timeZone, now);
  const due = dueDate ?? new Date(localNoon(now, timeZone));
  const local = new TZDate(due, timeZone);
  return {
    dueDate: due,
    recurrence: {
      ...rule,
      timeZone,
      ...((rule.frequency === "monthly" || rule.frequency === "yearly") && {
        dayOfMonth: rule.dayOfMonth ?? local.getDate(),
      }),
    },
  };
}

export function nextRepeatDueDate(dueDate: Date, rule: RepeatRule): Date {
  const due = localNoon(dueDate, rule.timeZone ?? UTC);
  switch (rule.frequency) {
    case "daily":
      return new Date(addDays(due, rule.interval));
    case "weekly": {
      const weekStart = rule.weekStartsOn ?? 1;
      const offset = (weekday: number) => (weekday - weekStart + 7) % 7;
      const current = offset(due.getDay());
      const days = (rule.weekdays ?? [due.getDay()]).map(offset).sort((a, b) => a - b);
      const laterThisWeek = days.find((day) => day > current);
      return new Date(addDays(due, (laterThisWeek ?? rule.interval * 7 + days[0]) - current));
    }
    case "monthly":
    case "yearly": {
      const day = rule.dayOfMonth ?? due.getDate();
      due.setDate(1);
      due.setMonth(due.getMonth() + rule.interval * (rule.frequency === "yearly" ? 12 : 1));
      const lastDay = new Date(Date.UTC(due.getFullYear(), due.getMonth() + 1, 0)).getUTCDate();
      due.setDate(Math.min(day, lastDay));
      return new Date(due);
    }
  }
}
