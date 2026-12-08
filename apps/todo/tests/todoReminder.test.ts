import { describe, expect, it, vi } from "vitest";
import { carryTaskReminder, reminderInstant } from "@/lib/todo-reminder-time";
import { dispatchTodoReminders, matchesDispatchSecret, pushOutcome } from "@/lib/todo-reminder-dispatch";

const database = vi.hoisted(() => ({ $queryRaw: vi.fn(), $transaction: vi.fn(), todoReminderDelivery: { deleteMany: vi.fn() } }));
vi.mock("@/lib/prisma", () => ({ prisma: database, todoDatabaseSchema: "todo" }));

describe("reminder wall time", () => {
  const zone = "Europe/Amsterdam";
  const repeatZone = "America/Los_Angeles";
  const priorDue = new Date("2026-03-28T19:00:00Z");
  const nextDue = new Date("2026-03-29T19:00:00Z");

  it("uses the first valid minute in a gap and retains the original clock time on the next repeat", () => {
    const task = { reminderAt: new Date("2026-03-28T01:30:00Z"), reminderZone: zone, reminderTime: "02:30", reminderUserId: "owner" };
    const crossed = carryTaskReminder(task, priorDue, nextDue, repeatZone);
    expect(crossed).toMatchObject({ reminderAt: new Date("2026-03-29T01:00:00Z"), reminderTime: "02:30" });
    expect(carryTaskReminder({ ...task, ...crossed }, nextDue, new Date("2026-03-30T19:00:00Z"), repeatZone))
      .toMatchObject({ reminderAt: new Date("2026-03-30T00:30:00Z"), reminderTime: "02:30" });
  });

  it("preserves the calendar-day lead and the time across a shorter repeat day", () => {
    const task = { reminderAt: new Date("2026-03-27T18:00:00Z"), reminderZone: zone, reminderTime: "19:00", reminderUserId: "owner" };
    expect(carryTaskReminder(task, priorDue, new Date("2026-04-04T19:00:00Z"), repeatZone))
      .toMatchObject({ reminderAt: new Date("2026-04-03T17:00:00Z") });
  });

  it("chooses the earlier instant in a fold and rejects invalid input", () => {
    expect(reminderInstant("2026-10-25", "02:30", zone)).toEqual(new Date("2026-10-25T00:30:00Z"));
    expect(reminderInstant("2026-03-29", "02:13", zone)).toEqual(new Date("2026-03-29T01:00:00Z"));
    expect(reminderInstant("2026-10-04", "02:14", "Australia/Lord_Howe")).toEqual(new Date("2026-10-03T15:30:00Z"));
    expect(reminderInstant("2026-02-31", "09:00", zone)).toBeNull();
    expect(reminderInstant("2026-02-01", "25:00", zone)).toBeNull();
  });
});

describe("dispatch policy", () => {
  it("does not deliver anything unless it owns a claim", async () => {
    database.$queryRaw.mockResolvedValue([]);
    const send = vi.fn();
    await expect(dispatchTodoReminders(send)).resolves.toMatchObject({ claimed: 0, sent: 0 });
    expect(send).not.toHaveBeenCalled();
    expect(database.$transaction).not.toHaveBeenCalled();
  });

  it("retries explicit throttling and unavailability twice and stops on an uncertain outcome", () => {
    const now = new Date("2026-12-08T10:00:00Z");
    expect(pushOutcome(201, 1, now)).toEqual({ status: "sent", nextAttemptAt: null });
    expect(pushOutcome(429, 1, now)).toEqual({ status: "retry", nextAttemptAt: new Date("2026-12-08T10:01:00Z") });
    expect(pushOutcome(503, 2, now)).toEqual({ status: "retry", nextAttemptAt: new Date("2026-12-08T10:02:00Z") });
    for (const [code, attempt] of [[429, 3], [404, 1], [410, 1], [null, 1]] as const) {
      expect(pushOutcome(code, attempt, now)).toEqual({ status: "failed", nextAttemptAt: null });
    }
  });

  it("requires the configured bearer secret", () => {
    expect(matchesDispatchSecret(undefined, "Bearer secret")).toBe(false);
    expect(matchesDispatchSecret("secret", null)).toBe(false);
    expect(matchesDispatchSecret("secret", "Bearer wrong")).toBe(false);
    expect(matchesDispatchSecret("secret", "Bearer secret")).toBe(true);
  });
});
