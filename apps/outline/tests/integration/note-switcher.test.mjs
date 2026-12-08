import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { createRequire } from "node:module";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { createOutlineTestDatabase } from "../helpers/database.mjs";

const port = Number(process.env.OUTLINE_TEST_PORT ?? 3940);
const origin = `http://localhost:${port}`;
const db = await createOutlineTestDatabase("impl_2a");
const server = spawn(process.execPath, [
  createRequire(import.meta.url).resolve("next/dist/bin/next"), "start", "-p", String(port), "-H", "localhost",
], {
  cwd: fileURLToPath(new URL("../../", import.meta.url)),
  env: {
    ...process.env,
    DATABASE_URL: db.url,
    DATABASE_SCHEMA: db.schema,
    OUTLINE_DATABASE_URL: db.url,
    OUTLINE_DIRECT_URL: db.url,
    OUTLINE_DATABASE_SCHEMA: db.schema,
    ACCOUNT_DATABASE_URL: "",
    ACCOUNT_DATABASE_SCHEMA: "",
    NEXT_PUBLIC_ACCOUNT_URL: "",
    AUTH_COOKIE_DOMAIN: "",
    BETTER_AUTH_URL: origin,
    BETTER_AUTH_SECRET: "outline-switcher-test-secret-at-least-32-characters",
  },
  stdio: ["ignore", "pipe", "pipe"],
});
let logs = "";
server.stdout.on("data", (chunk) => { logs += chunk; });
server.stderr.on("data", (chunk) => { logs += chunk; });
let browser;

async function expectTitle(page, title) {
  await page.waitForFunction(
    ({ title }) => Array.from(document.querySelectorAll('input[aria-label="Note title"]'))
      .some((input) => input.value === title && input.getClientRects().length),
    { title },
  );
}

try {
  for (let attempt = 0; ; attempt++) {
    if (server.exitCode !== null || attempt === 99) throw new Error(logs);
    if (await fetch(origin + "/login").then((response) => response.ok, () => false)) break;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  browser = await chromium.launch();
  const principal = async (mobile = false) => {
    const context = await browser.newContext({
      viewport: { width: mobile ? 390 : 1280, height: 900 },
      hasTouch: mobile,
      isMobile: mobile,
      reducedMotion: "reduce",
    });
    const signup = await context.request.post(origin + "/api/auth/sign-up/email", {
      data: { email: randomUUID() + "@example.test", password: "test-password-only", name: "Switcher test" },
      headers: { origin },
    });
    assert.equal(signup.status(), 200, await signup.text());
    const { user } = await signup.json();
    const page = await context.newPage();
    await page.goto(origin);
    await page.getByRole("textbox", { name: "Note title", exact: true }).filter({ visible: true }).waitFor();
    return { page, id: user.id };
  };
  const owner = await principal();
  const other = await principal(true);
  const title = "Planning_2026";
  const second = "Planning review";
  const secret = "Planning_private";
  const create = async (id, name, body) => {
    const noteId = randomUUID();
    await db.pool.query(
      'INSERT INTO "Note" (id, title, body, "ownerId", "updatedAt") VALUES ($1, $2, $3, $4, NOW())',
      [noteId, name, body, id],
    );
    return noteId;
  };
  const body = [
    "# Release planning",
    "Use this note to prepare and review the next release.",
    "## This week",
    "- Confirm which changes are ready for review.",
    "- Update the release notes and check the support guide.",
    "- Share the test results with the team.",
    "## Project history",
    "The team reviewed the scope and recorded the remaining decisions. ".repeat(40),
    "Review the **launch date** with the team before Friday.",
  ].join("\n\n");
  const target = await create(owner.id, title, body);
  await create(owner.id, second, "Review decisions and assign actions.");
  await create(owner.id, "Reference", title);
  const otherTarget = await create(other.id, secret, body);
  for (let count = 0; count < 13; count++) await create(owner.id, `Archive ${count}`, "");

  const { page } = owner;
  const trigger = page.getByRole("button", { name: "Open note", exact: true });
  const switcher = page.getByRole("dialog", { name: "Open note", exact: true });
  const combo = switcher.getByRole("combobox");
  const options = switcher.getByRole("option");
  await trigger.focus();
  await page.keyboard.press("Control+p");
  await options.nth(11).waitFor();
  assert.equal(await options.count(), 12);
  await combo.fill("planning_");
  await options.getByText(title, { exact: true }).waitFor();
  assert.deepEqual(await options.allTextContents(), [title]);
  await combo.press("Escape");
  await switcher.waitFor({ state: "hidden" });
  await page.waitForFunction(() => document.activeElement?.getAttribute("aria-label") === "Open note");

  // A stale local recent ID from another owner cannot appear in the switcher.
  await page.evaluate((id) => {
    const key = Object.keys(localStorage).find((key) => key.startsWith("open-outline:recent-notes:"));
    if (!key) throw new Error("Recent notes were not recorded");
    localStorage.setItem(key, JSON.stringify([id]));
  }, otherTarget);
  await trigger.click();
  await options.nth(11).waitFor();
  assert.equal(await options.getByText(secret, { exact: true }).count(), 0);
  await combo.fill("planning");
  await options.getByText(second, { exact: true }).waitFor();
  assert.deepEqual(new Set(await options.allTextContents()), new Set([title, second]));
  await combo.press("ArrowDown");
  const pickedTitle = await switcher.locator('[aria-selected="true"]').textContent();
  await combo.press("Enter");
  await switcher.waitFor({ state: "hidden" });
  await expectTitle(page, pickedTitle);
  await trigger.click();
  await options.getByText(pickedTitle, { exact: true }).waitFor();
  assert.equal(await options.first().textContent(), pickedTitle);
  await combo.press("Escape");

  const mobile = other.page;
  const navigation = mobile.getByRole("button", { name: "Open OpenOutline navigation" });
  await navigation.tap();
  const mobileTrigger = mobile.getByRole("button", { name: "Open note", exact: true }).filter({ visible: true });
  const mobileSwitcher = mobile.getByRole("dialog", { name: "Open note", exact: true });
  await mobileTrigger.tap();
  await mobileSwitcher.getByRole("combobox").fill("planning_");
  await mobileSwitcher.getByRole("option", { name: secret }).waitFor();
  assert.deepEqual(await mobileSwitcher.getByRole("option").allTextContents(), [secret]);
  await mobileSwitcher.getByRole("combobox").press("Escape");
  await mobileSwitcher.waitFor({ state: "hidden" });
  await mobile.waitForFunction(() => document.activeElement?.getAttribute("aria-label") === "Open note");
  await mobileTrigger.tap();
  await mobileSwitcher.getByRole("combobox").fill(secret);
  await mobileSwitcher.getByRole("option", { name: secret }).tap();
  await expectTitle(mobile, secret);
  await mobile.getByRole("dialog").waitFor({ state: "hidden" });

  const screenshotDir = process.env.OUTLINE_TEST_SCREENSHOT_DIR;
  for (const [view, width, noteId] of [[page, 1280, target], [mobile, 390, otherTarget]]) {
    for (const colorScheme of ["light", "dark"]) {
      await view.emulateMedia({ colorScheme });
      await view.goto(origin + "/?note=" + noteId);
      await view.locator(`html.${colorScheme}`).waitFor();
      if (width === 390) await navigation.tap();
      await view.getByRole("button", { name: "Open note", exact: true }).filter({ visible: true }).click();
      const dialog = view.getByRole("dialog", { name: "Open note", exact: true });
      await dialog.getByRole("combobox").fill("Planning");
      await dialog.getByRole("option").first().waitFor();
      if (screenshotDir) await view.screenshot({ path: join(screenshotDir, `impl-2A-switcher-${width}-${colorScheme}.png`) });
      await dialog.getByRole("combobox").press("Escape");
      await dialog.waitFor({ state: "hidden" });
      await view.getByRole("searchbox", { name: "Search notes" }).filter({ visible: true }).fill("launch date");
      const highlight = view.locator("mark").filter({ hasText: "launch date", visible: true });
      await highlight.waitFor();
      assert.ok(await highlight.evaluate((mark) =>
        mark.getBoundingClientRect().bottom <= mark.parentElement.getBoundingClientRect().bottom,
      ), "The first match must fit inside the displayed excerpt");
      assert.match(await highlight.locator("..").textContent(), /Review the launch date with the team/);
      if (screenshotDir) await view.screenshot({ path: join(screenshotDir, `impl-2A-search-${width}-${colorScheme}.png`) });
    }
  }
  console.log("Outline switcher ownership, title-only literal search, recents, keyboard and touch, and highlighted excerpts passed.");
} finally {
  await browser?.close();
  if (server.exitCode === null) {
    server.kill();
    await once(server, "exit");
  }
  await db.close();
}
