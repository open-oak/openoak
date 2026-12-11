import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdir } from "node:fs/promises";
import { createRequire } from "node:module";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { createOutlineTestDatabase } from "../helpers/database.mjs";

const db = await createOutlineTestDatabase("impl_3a");
const port = process.env.OUTLINE_TEST_PORT ?? "3920";
const origin = `http://localhost:${port}`;
const offlineNotice = "Offline. Changes are saved on this device.";
const savedText = "Draft recovered after an offline reload.";
const staleText = "Private draft from the first account.";
let server, browser, prisma;
let logs = "";
const hydrationErrors = [];
const appDirectory = fileURLToPath(new URL("../../", import.meta.url));
const screenshots = process.env.OUTLINE_TEST_SCREENSHOTS;
const editor = (page) => page.locator('[contenteditable="true"][aria-label="Note text"]');
const notice = (page) => page.getByText(offlineNotice, { exact: true });

async function signUp(context, name) {
  const account = { email: `${randomUUID()}@example.test`, password: "test-password-only", name };
  const response = await context.request.post(`${origin}/api/auth/sign-up/email`, {
    data: account, headers: { origin },
  });
  assert.equal(response.status(), 200, await response.text());
  const { user } = await response.json();
  return { ...account, id: user.id };
}

async function makePage(context, url) {
  const page = await context.newPage();
  page.on("dialog", (dialog) => dialog.accept());
  page.on("pageerror", (error) => {
    if (/hydrat|Minified React error #(418|423|425)/i.test(error.message)) hydrationErrors.push(error.message);
  });
  page.on("console", (message) => {
    if (message.type() === "error" && /hydrat|Minified React error #(418|423|425)/i.test(message.text())) {
      hydrationErrors.push(message.text());
    }
  });
  await page.goto(url);
  return page;
}

async function waitForDraft(page, ownerId, noteId, expected) {
  async function matches() {
    return page.evaluate(async ({ ownerId, noteId, expected }) => {
      const matches = await new Promise((resolve, reject) => {
        const open = indexedDB.open("openoutline-drafts");
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const db = open.result;
          if (!db.objectStoreNames.contains("drafts")) {
            db.close();
            resolve([]);
            return;
          }
          const read = db.transaction("drafts").objectStore("drafts").index("note").getAll([ownerId, noteId]);
          read.onerror = () => reject(read.error);
          read.onsuccess = () => { db.close(); resolve(read.result); };
        };
      });
      return expected === null ? matches.length === 0 : matches.some((item) => item.patch.body === expected);
    }, { ownerId, noteId, expected });
  }

  for (let attempt = 0; attempt < 100; attempt++) {
    if (await matches()) return;
    await delay(50);
  }
  assert.fail(`Local draft storage did not reach the expected state for ${noteId}`);
}

async function editOffline(context, page, ownerId, noteId, text) {
  await editor(page).waitFor();
  await context.setOffline(true);
  await notice(page).waitFor();
  assert.equal(await page.locator(".pwa-offline-notice").isVisible(), false);
  await editor(page).fill(text);
  await waitForDraft(page, ownerId, noteId, text);
}

async function saveOnline(page, text) {
  const request = page.waitForResponse((response) =>
    response.request().method() === "POST" && response.request().postData()?.includes('"baseRevision"'));
  await editor(page).fill(text);
  await page.getByRole("textbox", { name: "Note title", exact: true }).filter({ visible: true }).click();
  assert.equal((await request).status(), 200);
  await page.getByText("Saved", { exact: true }).filter({ visible: true }).waitFor();
}

try {
  const env = {
    ...process.env,
    DATABASE_URL: db.url,
    DIRECT_URL: db.url,
    DATABASE_SCHEMA: db.schema,
    OUTLINE_DATABASE_URL: db.url,
    OUTLINE_DIRECT_URL: db.url,
    OUTLINE_DATABASE_SCHEMA: db.schema,
    ACCOUNT_DATABASE_URL: "",
    ACCOUNT_DATABASE_SCHEMA: "",
    NEXT_PUBLIC_ACCOUNT_URL: "",
    AUTH_COOKIE_DOMAIN: "",
    BETTER_AUTH_URL: origin,
    BETTER_AUTH_SECRET: "outline-offline-drafts-test-secret-only",
    NODE_ENV: "production",
  };
  Object.assign(process.env, {
    DATABASE_URL: db.url, OUTLINE_DATABASE_URL: db.url, OUTLINE_DATABASE_SCHEMA: db.schema,
  });
  ({ prisma } = await import("../../lib/prisma.ts"));
  const { outlineCreateNote, outlineGetNote } = await import("../../lib/mcp.ts");

  server = spawn(process.execPath, [
    createRequire(import.meta.url).resolve("next/dist/bin/next"), "start", "-H", "127.0.0.1", "-p", port,
  ], { cwd: appDirectory, env, stdio: ["ignore", "pipe", "pipe"] });
  server.stdout.on("data", (chunk) => { logs += chunk; });
  server.stderr.on("data", (chunk) => { logs += chunk; });
  for (let attempt = 0; ; attempt++) {
    if (await fetch(origin + "/login").then((response) => response.ok, () => false)) break;
    if (attempt === 99 || server.exitCode !== null) throw new Error(logs);
    await delay(100);
  }

  browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, reducedMotion: "reduce" });
  context.setDefaultTimeout(15_000);
  const alice = await signUp(context, "Alice Drafts");
  const note = await outlineCreateNote(alice.id, { title: "Offline drafts", body: "Original text" });
  const url = `${origin}/?note=${note.id}`;
  // Disable HTTP caching so the reconnect navigation exercises the server.
  const forward = (route) => route.continue();
  await context.route(`${origin}/**`, forward);
  let page = await makePage(context, url);
  await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller));

  await editOffline(context, page, alice.id, note.id, savedText);
  await page.reload();
  await page.getByRole("heading", { name: "OpenOutline is offline" }).waitFor();
  assert.equal((await outlineGetNote(alice.id, note.id)).body, "Original text");
  await page.close();
  await context.setOffline(false);
  page = await makePage(context, url);
  await editor(page).getByText(savedText, { exact: true }).waitFor();
  await page.getByText("Saved", { exact: true }).filter({ visible: true }).waitFor();
  assert.equal((await outlineGetNote(alice.id, note.id)).body, savedText);
  await waitForDraft(page, alice.id, note.id, null);
  await context.unroute(`${origin}/**`, forward);
  console.log("Offline reload, authenticated recovery and acknowledgement passed");

  await editOffline(context, page, alice.id, note.id, "Retry without reload");
  await context.setOffline(false);
  await waitForDraft(page, alice.id, note.id, null);
  assert.equal((await outlineGetNote(alice.id, note.id)).body, "Retry without reload");

  const competitor = await browser.newContext({ storageState: await context.storageState() });
  const second = await makePage(competitor, url);
  await editOffline(context, page, alice.id, note.id, staleText);
  await page.close();
  await saveOnline(second, "Version saved from another tab.");
  await competitor.close();
  await context.setOffline(false);
  const landing = await outlineCreateNote(alice.id, { title: "Another note", body: "Another note body" });
  const restored = await makePage(context, `${origin}/?note=${landing.id}`);
  await editor(restored).getByText("Another note body", { exact: true }).waitFor();
  await restored.getByRole("button", { name: /^Offline drafts\b/ }).click();
  await restored.waitForURL(url);
  await restored.getByRole("button", { name: "Keep my version" }).waitFor();
  await editor(restored).getByText(staleText, { exact: true }).waitFor();
  assert.equal((await outlineGetNote(alice.id, note.id)).body, "Version saved from another tab.");
  console.log("Stale draft shows the conflict banner without overwriting the server");

  if (screenshots) {
    await mkdir(screenshots, { recursive: true });
    for (const width of [1280, 390]) {
      for (const colorScheme of ["light", "dark"]) {
        await restored.setViewportSize({ width, height: 900 });
        await restored.emulateMedia({ colorScheme });
        await restored.locator(`html.${colorScheme}`).waitFor();
        await context.setOffline(true);
        await notice(restored).waitFor();
        await restored.screenshot({ path: join(screenshots, `impl-3A-${width}-${colorScheme}.png`) });
        await context.setOffline(false);
        await notice(restored).waitFor({ state: "hidden" });
      }
    }
    await restored.setViewportSize({ width: 1280, height: 900 });
  }

  const signedOut = await context.request.post(`${origin}/api/auth/sign-out`, { headers: { origin }, data: {} });
  assert.equal(signedOut.status(), 200);
  const bob = await signUp(context, "Bob Drafts");
  const bobNote = await outlineCreateNote(bob.id, { title: "Bob's note", body: "Bob's text" });
  await restored.goto(url);
  await restored.getByText("Bob's note", { exact: true }).waitFor();
  assert.equal(await restored.getByText(staleText, { exact: true }).count(), 0);
  await restored.goto(`${origin}/?note=${bobNote.id}`);
  await editor(restored).getByText("Bob's text", { exact: true }).waitFor();
  await waitForDraft(restored, alice.id, note.id, staleText);
  assert.equal(await restored.getByRole("button", { name: "Keep my version" }).count(), 0);

  await db.pool.query('DELETE FROM "User" WHERE id = $1', [alice.id]);
  await restored.reload();
  await waitForDraft(restored, alice.id, note.id, null);
  await editor(restored).getByText("Bob's text", { exact: true }).waitFor();
  console.log("Account switch, draft retention on sign-out and cleanup after account deletion passed");

  const blocked = await browser.newContext({ storageState: await context.storageState() });
  await blocked.addInitScript(() => {
    Object.defineProperty(window, "indexedDB", { get() { throw new Error("Storage blocked"); } });
  });
  const fallback = await makePage(blocked, `${origin}/?note=${bobNote.id}`);
  const storageNotice = fallback.getByText("Local draft storage is unavailable.", { exact: false });
  await storageNotice.waitFor();
  await saveOnline(fallback, "Online save with local storage blocked");
  assert.equal(await storageNotice.count(), 1);
  assert.equal((await outlineGetNote(bob.id, bobNote.id)).body, "Online save with local storage blocked");
  assert.deepEqual(hydrationErrors, []);
  console.log("Storage fallback and hydration checks passed");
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
