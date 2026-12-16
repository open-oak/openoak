import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdir, readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { createOutlineTestDatabase } from "../helpers/database.mjs";
import { openNoteOptions } from "../helpers/note-options.mjs";

const db = await createOutlineTestDatabase("impl_2c_browser");
const port = process.env.OUTLINE_TEST_PORT ?? "3906";
const origin = `http://localhost:${port}`;
const screenshots = process.env.OUTLINE_TEST_SCREENSHOTS;
const errors = [];
let server, browser, prisma;
let logs = "";

const editorFor = (page) => page.locator('[contenteditable="true"][aria-label="Note text"]');
const titleFor = (page) => page.getByRole("textbox", { name: "Note title", exact: true }).filter({ visible: true });
const awaitCondition = async (check) => {
  for (let attempt = 0; attempt < 100; attempt++) {
    if (await check()) return;
    await delay(100);
  }
  assert.fail("Timed out waiting for the expected state");
};

try {
  const database = {
    DATABASE_URL: db.url,
    DATABASE_SCHEMA: db.schema,
    OUTLINE_DATABASE_URL: db.url,
    OUTLINE_DATABASE_SCHEMA: db.schema,
  };
  Object.assign(process.env, database);
  ({ prisma } = await import("../../lib/prisma.ts"));
  const { outlineCreateNote, outlineGetNote, outlineUpdateNote } = await import("../../lib/mcp.ts");

  server = spawn(process.execPath, [
    createRequire(import.meta.url).resolve("next/dist/bin/next"), "start", "-p", port, "--hostname", "127.0.0.1",
  ], {
    cwd: fileURLToPath(new URL("../../", import.meta.url)),
    env: {
      ...process.env,
      ...database,
      ACCOUNT_DATABASE_URL: "",
      ACCOUNT_DATABASE_SCHEMA: "",
      AUTH_COOKIE_DOMAIN: "",
      NEXT_PUBLIC_ACCOUNT_URL: "",
      BETTER_AUTH_URL: origin,
      BETTER_AUTH_SECRET: "outline-link-picker-test-secret-only",
      NODE_ENV: "production",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  server.stdout.on("data", (chunk) => { logs += chunk; });
  server.stderr.on("data", (chunk) => { logs += chunk; });
  await awaitCondition(() => fetch(origin + "/login").then((response) => response.ok, () => false));
  browser = await chromium.launch({ headless: true });
  if (screenshots) await mkdir(screenshots, { recursive: true });

  function configureContext(context) {
    context.setDefaultTimeout(10_000);
    context.on("page", (page) => {
      page.on("pageerror", (error) => errors.push(error.message));
      page.on("console", (message) => {
        if (["warning", "error"].includes(message.type()) && /hydrat|server.render|react error #4(?:18|23|25)/i.test(message.text())) {
          errors.push(message.text());
        }
      });
    });
  }

  async function principal(context) {
    configureContext(context);
    const signup = await context.request.post(origin + "/api/auth/sign-up/email", {
      data: { email: randomUUID() + "@example.test", password: "test-password-only", name: "Note links test" },
      headers: { origin },
    });
    assert.equal(signup.status(), 200, await signup.text());
    return (await signup.json()).user.id;
  }

  const other = await browser.newContext();
  const otherId = await principal(other);
  await outlineCreateNote(otherId, { title: "Hidden note title" });

  const owner = await browser.newContext();
  const ownerId = await principal(owner);
  const storageState = await owner.storageState();
  const target = await outlineCreateNote(ownerId, {
    title: "Workshop plan [draft]",
    body: "Outline the agenda and collect feedback before the workshop.",
  });
  const sourceBody = "The workshop team will review the agenda next week.";
  const source = await outlineCreateNote(ownerId, { title: "Project overview", body: sourceBody });
  const href = `/?note=${target.id}`;

  for (const width of [1280, 390]) {
    for (const colorScheme of ["light", "dark"]) {
      const touch = width === 390;
      const context = await browser.newContext({
        viewport: { width, height: 900 }, isMobile: touch, hasTouch: touch, colorScheme, storageState, reducedMotion: "reduce",
      });
      configureContext(context);
      const page = await context.newPage();
      await page.goto(origin + `/?note=${source.id}`);
      const editor = editorFor(page);
      await editor.click();
      await editor.press("Control+End");
      await editor.press("Enter");
      const linkControl = page.getByRole("button", { name: "Link", exact: true }).filter({ visible: true });
      const picker = page.getByRole("dialog", { name: "Link to a note" });
      await editor.pressSequentially("[[");
      await picker.waitFor();

      if (touch) {
        await page.keyboard.press("Escape");
        await picker.waitFor({ state: "hidden" });
        assert.match(await editor.innerText(), /\[\[/);
        // Test the toolbar entry point separately from the typed trigger.
        await editor.fill(sourceBody);
        await editor.press("Control+End");
        await editor.press("Enter");
        await linkControl.tap();
        await page.getByRole("menuitem", { name: "Link to a note" }).tap();
        await picker.waitFor();
      }

      const search = picker.getByRole("textbox", { name: "Search note titles" });
      await search.fill("Hidden note title");
      await picker.getByText("No notes found.", { exact: true }).waitFor();
      await search.fill("workshop");
      const choice = picker.getByRole("button", { name: target.title });
      await choice.waitFor();

      async function screenshot(name) {
        if (screenshots) await page.screenshot({ path: join(screenshots, `impl-2C-${name}-${width}-${colorScheme}.png`) });
      }

      await screenshot("picker");
      if (touch) await choice.tap();
      else {
        await search.press("ArrowDown");
        assert.ok(await choice.evaluate((element) => element === document.activeElement));
        await choice.press("Enter");
      }
      await picker.waitFor({ state: "hidden" });
      const rendered = editor.getByRole("link", { name: target.title });
      await rendered.waitFor();
      assert.equal(await rendered.getAttribute("href"), href);
      assert.doesNotMatch(await editor.innerText(), /\[\[/);
      await awaitCondition(async () => (await outlineGetNote(ownerId, source.id)).body
        .includes(String.raw`[Workshop plan \[draft\]](${href})`));
      await screenshot("rendered-link");

      if (!touch && colorScheme === "light") {
        const formats = await openNoteOptions(page, { submenu: "Download" });
        const [download] = await Promise.all([
          page.waitForEvent("download"),
          formats.getByRole("menuitem", { name: "Download Markdown", exact: true }).click(),
        ]);
        assert.ok((await readFile(await download.path(), "utf8")).includes(href));
      }

      let linkedPage;
      if (touch) {
        await rendered.tap();
        await linkControl.tap();
        [linkedPage] = await Promise.all([
          context.waitForEvent("page"),
          page.getByRole("menuitem", { name: "Open note", exact: true }).tap(),
        ]);
      } else {
        await rendered.click();
        assert.equal(context.pages().length, 1, "Plain clicks must leave the note open for editing");
        [linkedPage] = await Promise.all([
          context.waitForEvent("page"),
          rendered.click({ modifiers: ["Control"] }),
        ]);
      }
      await titleFor(linkedPage).waitFor();
      assert.equal(await titleFor(linkedPage).inputValue(), target.title);
      await linkedPage.close();

      await page.goto(origin + href);
      const backlinks = page.getByRole("region", { name: "Linked from" });
      const sourceLink = backlinks.getByRole("link", { name: source.title });
      await sourceLink.scrollIntoViewIfNeeded();
      assert.equal(await sourceLink.getAttribute("href"), `/?note=${source.id}`);
      await backlinks.getByText("The workshop team will review the agenda next week.", { exact: false }).waitFor();
      assert.deepEqual((await outlineGetNote(ownerId, target.id)).backlinks, [{ id: source.id, title: source.title }]);
      await screenshot("linked-from");

      const foreign = await other.newPage();
      await foreign.goto(origin + href);
      assert.equal(await foreign.getByText(source.title, { exact: true }).count(), 0);
      assert.equal(await foreign.getByRole("region", { name: "Linked from" }).count(), 0);
      await foreign.close();
      await context.close();
      const saved = await outlineGetNote(ownerId, source.id);
      await outlineUpdateNote(ownerId, { id: source.id, revision: saved.revision, body: sourceBody });
    }
  }

  const imported = await owner.request.post(origin + "/api/import/markdown", {
    data: {
      mode: "import", folderId: null,
      files: [{ name: "workshop-reference.md", content: `# Workshop reference\n\n[Read the plan](${href})` }],
    },
    headers: { origin },
  });
  assert.equal(imported.status(), 200, await imported.text());
  const links = (await outlineGetNote(ownerId, target.id)).backlinks;
  assert.deepEqual(links.map((link) => link.title), ["Workshop reference"]);
  assert.equal((await outlineGetNote(ownerId, links[0].id)).body, `[Read the plan](${href})`);

  const exportResponse = await owner.request.get(origin + "/api/export");
  assert.equal(exportResponse.status(), 200);
  const backup = await exportResponse.json();
  assert.ok(backup.notes.some((note) => note.id === target.id));
  assert.equal(backup.notes.find((note) => note.id === links[0].id).body, `[Read the plan](${href})`);

  assert.deepEqual(errors, [], "Browser errors or hydration warnings");
  console.log("Note link picker, keyboard, touch, rendered link, backlinks, and hydration checks passed");
} catch (error) {
  if (logs) console.error(logs);
  throw error;
} finally {
  await browser?.close();
  if (server && server.exitCode === null && server.signalCode === null) {
    const stopped = once(server, "exit");
    server.kill();
    await stopped;
  }
  await prisma?.$disconnect();
  await db.close();
}
