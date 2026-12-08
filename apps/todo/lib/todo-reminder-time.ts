import { TZDate, tzOffset } from "@date-fns/tz";

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const clockPattern = /^(?:[01]\d|2[0-3]):[0-5]\d$/;

export type TaskReminder = {
  reminderAt: Date | null;
  reminderZone: string | null;
  reminderTime: string | null;
};

export function parseReminderZone(value: unknown) {
  if (typeof value !== "string" || value.length > 255 || !/^[a-z]/i.test(value)) return null;
  try {
    return new Intl.DateTimeFormat("en", { timeZone: value }).resolvedOptions().timeZone;
  } catch {
    return null;
  }
}

export function isReminderTime(value: unknown): value is string {
  return typeof value === "string" && clockPattern.test(value);
}

function localDay(instant: Date, zone: string) {
  const local = new TZDate(instant, zone);
  return new Date(Date.UTC(local.getFullYear(), local.getMonth(), local.getDate()));
}

export function reminderLocalDay(instant: Date, zone: string) {
  return localDay(instant, zone).toISOString().slice(0, 10);
}

export function reminderInstant(day: string, time: string, zone: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !isReminderTime(time)) return null;
  const wall = new Date(`${day}T${time}:00Z`);
  if (!Number.isFinite(+wall) || wall.toISOString().slice(0, 10) !== day) return null;

  const start = new Date(+wall - 2 * DAY);
  const end = new Date(+wall + 2 * DAY);
  const offsets = [tzOffset(zone, start), tzOffset(zone, end)];
  // Prefer the earlier instant when the clock repeats.
  const matches = offsets.map((offset) => new Date(+wall - offset * MINUTE))
    .filter((instant) => +instant + tzOffset(zone, instant) * MINUTE === +wall);
  if (matches.length) return new Date(Math.min(...matches.map(Number)));

  // The old and new offsets place an invalid wall time on opposite
  // sides of the transition. Find the first minute with the new offset.
  const [before, after] = offsets;
  let low = Math.floor(+wall / MINUTE - after);
  let high = Math.ceil(+wall / MINUTE - before);
  if (!(low < high) || tzOffset(zone, new Date(low * MINUTE)) !== before
    || tzOffset(zone, new Date(high * MINUTE)) !== after) return null;
  while (high - low > 1) {
    const mid = Math.floor((low + high) / 2);
    if (tzOffset(zone, new Date(mid * MINUTE)) === before) low = mid;
    else high = mid;
  }
  return new Date(high * MINUTE);
}

export function carryTaskReminder(
  task: TaskReminder & { reminderUserId: string | null }, previousDue: Date, nextDue: Date, repeatZone: string,
) {
  const { reminderAt, reminderZone, reminderTime, reminderUserId } = task;
  if (!reminderAt || !reminderZone || !reminderTime || !reminderUserId) return {};
  const delta = +localDay(nextDue, repeatZone) - +localDay(previousDue, repeatZone);
  const day = new Date(+localDay(reminderAt, reminderZone) + delta).toISOString().slice(0, 10);
  return {
    reminderAt: reminderInstant(day, reminderTime, reminderZone) ?? new Date(+reminderAt + delta),
    reminderZone, reminderTime, reminderUserId,
  };
}
