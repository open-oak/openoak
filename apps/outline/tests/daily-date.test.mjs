import assert from "node:assert/strict";
import test from "node:test";
import { dailyNoteTitle, localDailyDate, parseDailyDate } from "../lib/daily-date.ts";

test("the same instant can be different dates in different IANA time zones", () => {
  const instant = new Date("2026-12-08T00:15:00Z");
  assert.equal(dailyNoteTitle(localDailyDate("Europe/Amsterdam", instant)), "Tuesday 8 December 2026");
  assert.equal(dailyNoteTitle(localDailyDate("America/Los_Angeles", instant)), "Monday 7 December 2026");
  assert.equal(dailyNoteTitle(localDailyDate("Pacific/Kiritimati", new Date("2026-12-08T12:00:00Z"))), "Wednesday 9 December 2026");
});

test("spring and fall clock changes preserve the local calendar date", () => {
  for (const [zone, instants, title] of [
    ["Europe/Amsterdam", ["2026-03-29T00:59Z", "2026-03-29T01:00Z"], "Sunday 29 March 2026"],
    ["America/New_York", ["2026-11-01T05:30Z", "2026-11-01T06:30Z"], "Sunday 1 November 2026"],
  ]) {
    for (const instant of instants) assert.equal(dailyNoteTitle(localDailyDate(zone, new Date(instant))), title);
  }
  assert.equal(dailyNoteTitle(localDailyDate("America/New_York", new Date("2026-11-01T03:59Z"))), "Saturday 31 October 2026");
  assert.equal(dailyNoteTitle(localDailyDate("America/New_York", new Date("2026-11-01T04:00Z"))), "Sunday 1 November 2026");
});

test("daily dates and IANA time zones are validated", () => {
  assert.equal(parseDailyDate("2028-02-29").toISOString(), "2028-02-29T00:00:00.000Z");
  for (const invalid of ["2026-02-29", "2026-04-31", "2026-2-01", "0000-01-01", "2026-01-01T00:00Z"]) {
    assert.equal(parseDailyDate(invalid), null);
  }
  for (const invalid of ["", "Europe/Unknown", "+02:00", undefined]) {
    assert.equal(localDailyDate(invalid), null);
  }
});
