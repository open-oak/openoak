import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { createOutlineTestDatabase } from "../helpers/database.mjs";
import { openNoteOptions } from "../helpers/note-options.mjs";

// Run from a production build with OUTLINE_TEST_DATABASE_URL set.
const port = process.env.OUTLINE_BROWSER_PORT ?? "3910";
const origin = `http://localhost:${port}`;
const screenshots = process.env.OUTLINE_SCREENSHOT_DIR;
const db = await createOutlineTestDatabase("impl_2g");
const server = spawn(process.execPath, [
  createRequire(import.meta.url).resolve("next/dist/bin/next"), "start", "-p", port, "-H", "127.0.0.1",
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
    AUTH_COOKIE_DOMAIN: "",
    NEXT_PUBLIC_ACCOUNT_URL: "",
    BETTER_AUTH_URL: origin,
    BETTER_AUTH_SECRET: "outline-fold-test-secret-at-least-32-characters",
  },
  stdio: ["ignore", "pipe", "pipe"],
});
let logs = "";
server.stdout.on("data", (chunk) => { logs += chunk; });
server.stderr.on("data", (chunk) => { logs += chunk; });
let browser;

try {
  for (let attempt = 0; ; attempt++) {
    if (server.exitCode !== null || attempt === 100) throw new Error(logs);
    if (await fetch(origin + "/login").then((response) => response.ok, () => false)) break;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, permissions: ["clipboard-read", "clipboard-write"] });
  const errors = [];
  const blockedStyles = [];
  function trackErrors(page) {
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("console", (message) => {
      const text = message.text();
      if (text.startsWith("Applying inline style violates the following Content Security Policy")) {
        blockedStyles.push(text);
      } else if (message.type() === "error" || /hydrat/i.test(text)) {
        errors.push(text);
      }
    });
  }
  const signup = await context.request.post(origin + "/api/auth/sign-up/email", {
    data: { email: randomUUID() + "@example.test", password: "test-password-only", name: "Heading test" },
    headers: { origin },
  });
  assert.equal(signup.status(), 200, await signup.text());
  const { user } = await signup.json();
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  trackErrors(page);
  await page.goto(origin);
  await page.getByLabel("Note text").waitFor();

  const body = "## Field notes\n\nThe harbor was clear at sunrise.\n\n### Observations\n\nCheck the tide chart before departure.\n\n## Next steps\n\nReview the weather report.";
  const otherBody = "## Separate note\n\nThis section stays open.";
  const insertNote = async (title, text) => {
    const id = randomUUID();
    await db.pool.query(
      'INSERT INTO "Note" (id, title, body, "ownerId", "updatedAt") VALUES ($1, $2, $3, $4, NOW())',
      [id, title, text, user.id],
    );
    return id;
  };
  const id = await insertNote("Harbor log", body);
  await insertNote("Weather log", otherBody);
  const readNote = async () => (await db.pool.query('SELECT body, "updatedAt" FROM "Note" WHERE id = $1', [id])).rows[0];
  const before = await readNote();
  const noteUrl = origin + "/?note=" + id;
  await page.goto(noteUrl);

  const editor = page.getByLabel("Note text");
  const heading = editor.locator("h2").filter({ hasText: "Field notes" });
  const paragraph = editor.getByText("The harbor was clear at sunrise.", { exact: true });
  const fold = heading.locator("button");
  await paragraph.waitFor();
  await heading.hover();
  await fold.click();
  await paragraph.waitFor({ state: "hidden" });
  assert.equal(await fold.getAttribute("aria-expanded"), "false");
  await editor.getByText("Review the weather report.").waitFor();

  await page.getByRole("button", { name: /^Weather log\b/ }).click();
  await editor.getByText("This section stays open.").waitFor();
  await page.getByRole("button", { name: /^Harbor log\b/ }).click();
  await fold.waitFor();
  await paragraph.waitFor({ state: "hidden" });
  assert.equal(await fold.getAttribute("aria-expanded"), "false");
  await page.reload();
  await fold.waitFor();
  assert.equal(await fold.getAttribute("aria-expanded"), "false");

  await heading.click({ position: { x: 25, y: 10 } });
  await page.keyboard.press("End");
  await page.waitForFunction(() => {
    const selection = window.getSelection();
    const text = selection?.anchorNode?.textContent;
    return text === "Field notes" && selection.anchorOffset === text.length;
  });
  await page.keyboard.press("ArrowRight");
  await paragraph.waitFor();
  assert.equal(await fold.getAttribute("aria-expanded"), "true");
  await page.keyboard.press("Control+.");
  await paragraph.waitFor({ state: "hidden" });
  await page.keyboard.press("Control+z");
  assert.equal(await fold.getAttribute("aria-expanded"), "false");
  await page.keyboard.press("Control+f");
  await paragraph.waitFor();

  await heading.hover();
  await fold.click();
  await paragraph.waitFor({ state: "hidden" });
  const noteOptions = await openNoteOptions(page);
  await noteOptions.getByRole("menuitem", { name: "Copy as Markdown", exact: true }).click();
  await page.getByText("Note copied.").waitFor();
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), "Harbor log\n\n" + body);
  const formats = await openNoteOptions(page, { submenu: "Download" });
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    formats.getByRole("menuitem", { name: "Download Markdown", exact: true }).click(),
  ]);
  assert.match(await readFile(await download.path(), "utf8"), /Check the tide chart before departure\./);
  assert.deepEqual(await readNote(), before);

  await paragraph.waitFor({ state: "hidden" });
  await editor.getByText("Review the weather report.").waitFor();
  await page.getByRole("searchbox").fill("tide chart");
  await editor.locator(".note-search-match").filter({ hasText: "tide chart" }).waitFor();
  assert.deepEqual(await readNote(), before);

  if (screenshots) {
    await mkdir(screenshots, { recursive: true });
    const storageState = await context.storageState();
    for (const mode of ["light", "dark"]) {
      for (const width of [1280, 390]) {
        const mobile = width === 390;
        const view = await browser.newContext({
          storageState,
          viewport: { width, height: mobile ? 844 : 900 },
          colorScheme: mode,
          hasTouch: mobile,
          reducedMotion: "reduce",
        });
        await view.addInitScript((theme) => localStorage.setItem("open-outline-mode", theme), mode);
        const snapshot = await view.newPage();
        trackErrors(snapshot);
        await snapshot.goto(noteUrl);
        const snapshotHeading = snapshot.getByLabel("Note text").locator("h2").filter({ hasText: "Field notes" });
        const button = snapshotHeading.getByRole("button");
        await button.waitFor();
        await snapshot.waitForFunction((theme) => document.documentElement.classList.contains(theme), mode);
        if (mobile) {
          const box = await button.boundingBox();
          assert.ok(box.width >= 44 && box.height >= 44);
        } else {
          await snapshotHeading.hover();
        }
        await snapshot.screenshot({ path: join(screenshots, `impl-2G-${width}-${mode}-unfolded.png`) });
        if (mobile) await button.tap();
        else await button.click();
        await snapshot.getByText("The harbor was clear at sunrise.", { exact: true }).waitFor({ state: "hidden" });
        await snapshot.getByText("Review the weather report.", { exact: true }).waitFor();
        await snapshot.screenshot({ path: join(screenshots, `impl-2G-${width}-${mode}-folded.png`) });
        await view.close();
      }
    }
  }

  await paragraph.click({ position: { x: 25, y: 10 } });
  await page.keyboard.press("End");
  await page.keyboard.insertText(" Bring binoculars.");
  const editedBody = body.replace("sunrise.", "sunrise. Bring binoculars.");
  for (let attempt = 0; ; attempt++) {
    const savedBody = (await readNote()).body;
    if (savedBody === editedBody) break;
    if (attempt === 49) assert.equal(savedBody, editedBody);
    await new Promise((resolve) => setTimeout(resolve, 100));
  }

  assert.deepEqual(errors, []);
  if (blockedStyles.length) console.log(`Observed ${blockedStyles.length} blocked inline styles from the page and menus.`);
  console.log("Heading folds passed in Chromium: controls, caret, search, persistence, full copy and export, unchanged database row, and no hydration errors.");
} finally {
  await browser?.close();
  if (server.exitCode === null) {
    server.kill();
    await once(server, "exit");
  }
  await db.close();
}
