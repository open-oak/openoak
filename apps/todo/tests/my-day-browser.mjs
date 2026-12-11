import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { chromium, devices } from "playwright";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../generated/prisma/client.ts";
import { getMyDayDates } from "../lib/todo-day.ts";

const appUrl = process.env.TODO_BROWSER_TEST_URL;
const databaseUrl = process.env.TODO_INTEGRATION_DATABASE_URL;
const schema = process.env.TODO_DATABASE_SCHEMA;
if (!appUrl || !databaseUrl || !schema) {
  throw new Error("Provide TODO_BROWSER_TEST_URL, TODO_INTEGRATION_DATABASE_URL and TODO_DATABASE_SCHEMA for a migrated standalone test app.");
}

const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: databaseUrl }, { schema }) });
const browser = await chromium.launch({ headless: true });
try {
  for (const [mode, viewport] of [
    ["desktop", { viewport: { width: 1440, height: 900 } }],
    ["mobile", devices["Pixel 7"]],
  ]) {
    const timeZone = "America/Los_Angeles";
    const context = await browser.newContext({ ...viewport, timezoneId: timeZone, reducedMotion: "reduce" });
    try {
      const email = `${randomUUID()}@example.test`;
      const signup = await context.request.post(`${appUrl}/api/auth/sign-up/email`, {
        headers: { origin: appUrl },
        data: { email, password: "my-day-browser-fixture", name: "My Day test" },
      });
      assert.equal(signup.status(), 200, await signup.text());
      const { user } = await signup.json();
      const page = await context.newPage();
      page.setDefaultTimeout(15_000);
      const errors = [];
      page.on("pageerror", (error) => errors.push(error.message));
      await page.goto(appUrl);
      await page.getByRole("heading", { name: "My Day", exact: true }).waitFor();

      const list = await prisma.list.findFirstOrThrow({ where: { ownerId: user.id, kind: "DEFAULT" } });
      const { today, tomorrow } = getMyDayDates(timeZone);
      const yesterday = new Date(today);
      yesterday.setUTCDate(yesterday.getUTCDate() - 1);
      const dueDate = new Date("2031-02-01T22:00:00Z");
      const [carry, dismiss] = await prisma.$transaction(
        ["Carry this task", "Dismiss this task"].map((title) => prisma.task.create({
          data: { title, listId: list.id, createdById: user.id, myDayDate: yesterday, dueDate },
        })),
      );
      await page.reload();
      const earlier = page.locator("details").filter({ has: page.getByText("From earlier", { exact: true }) });
      await earlier.waitFor();
      assert.equal(await earlier.evaluate((element) => element.open), false);
      await page.getByText("Nothing in My Day yet").waitFor();
      assert.equal(await page.getByRole("button", { name: "Open Carry this task", exact: true }).count(), 0);

      await earlier.getByText("From earlier", { exact: true }).click();
      await earlier.getByRole("listitem").filter({ hasText: carry.title }).getByRole("button", { name: "Add to today" }).click();
      const carryButton = page.getByRole("button", { name: "Open Carry this task", exact: true });
      await carryButton.waitFor();
      await earlier.getByRole("listitem").filter({ hasText: dismiss.title }).getByRole("button", { name: "Dismiss", exact: true }).click();
      await earlier.getByText("No unfinished tasks from earlier days.").waitFor();

      assert.deepEqual((await prisma.task.findUniqueOrThrow({ where: { id: carry.id } })).myDayDate, today);
      assert.equal((await prisma.task.findUniqueOrThrow({ where: { id: dismiss.id } })).myDayDate, null);

      await carryButton.click();
      await page.getByRole("button", { name: "Task options", exact: true }).click();
      await page.getByRole("menuitem", { name: "Plan for tomorrow", exact: true }).click();
      await page.getByRole("button", { name: "Close task details", exact: true }).click();
      await carryButton.waitFor({ state: "hidden" });
      const tomorrowSection = page.locator("details").filter({ has: page.getByText("Tomorrow", { exact: true }) });
      await tomorrowSection.getByText("Tomorrow", { exact: true }).click();
      await tomorrowSection.getByRole("button", { name: /Carry this task/ }).waitFor();
      const planned = await prisma.task.findUniqueOrThrow({ where: { id: carry.id } });
      assert.deepEqual(planned.myDayDate, tomorrow);
      assert.deepEqual(planned.dueDate, dueDate);
      const completedLink = page.locator('a[href="/completed"]');
      const allLink = page.locator('a[href="/all"]');
      assert.equal(await completedLink.count(), 0);
      assert.equal(await allLink.count(), 0);
      if (mode === "mobile") {
        await page.getByRole("button", { name: "Toggle sidebar", exact: true }).filter({ visible: true }).first().click();
      }
      await page.getByRole("button", { name: "Settings", exact: true }).filter({ visible: true }).click();
      for (const name of ["Show all", "Show completed"]) {
        const toggle = page.getByRole("switch", { name, exact: true });
        await toggle.click();
        await toggle.and(page.locator('[aria-checked="true"]')).waitFor();
      }
      await page.getByRole("button", { name: "Close settings", exact: true }).filter({ visible: true }).click();
      if (mode === "mobile") {
        await page.getByRole("button", { name: "Toggle sidebar", exact: true }).filter({ visible: true }).first().click();
      }
      await allLink.click();
      await page.getByRole("heading", { name: "All", exact: true }).waitFor();
      await page.getByRole("button", { name: "Open Carry this task", exact: true }).waitFor();
      await page.getByRole("button", { name: "Open Dismiss this task", exact: true }).waitFor();
      await page.goto(`${appUrl}/planned`);
      await page.getByRole("heading", { name: "Later 2", exact: true }).waitFor();
      await page.goto(`${appUrl}/completed`);
      await page.getByText("No completed tasks", { exact: true }).waitFor();
      assert.deepEqual(errors, []);
      console.log(`${mode}: fresh My Day, add to today, dismiss, plan for tomorrow and smart lists passed.`);
    } finally {
      await context.close();
    }
  }
} finally {
  await browser.close();
  await prisma.$disconnect();
}
