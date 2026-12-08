export const MAX_DAILY_NOTE_TEMPLATE_LENGTH = 10_000;

export function parseDailyDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith("0000")) return null;
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value ? null : date;
}

export function localDailyDate(timeZone: unknown, now = new Date()) {
  if (typeof timeZone !== "string" || !/^[a-z][a-z0-9_+/-]{0,127}$/i.test(timeZone)) return null;
  try {
    const parts = new Intl.DateTimeFormat("en-GB", {
      timeZone, year: "numeric", month: "2-digit", day: "2-digit",
    }).formatToParts(now);
    const part = (type: string) => parts.find((entry) => entry.type === type)?.value;
    return parseDailyDate(`${part("year")?.padStart(4, "0")}-${part("month")}-${part("day")}`);
  } catch (error) {
    if (error instanceof RangeError) return null;
    throw error;
  }
}

export function dailyNoteTitle(date: Date) {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "UTC", weekday: "long", day: "numeric", month: "long", year: "numeric",
  }).formatToParts(date).filter((part) => part.type !== "literal").map((part) => part.value).join(" ");
}
