import assert from "node:assert/strict";
import { once } from "node:events";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdir } from "node:fs/promises";
import { createRequire } from "node:module";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium, request } from "playwright";
import { createOutlineTestDatabase } from "../helpers/database.mjs";

const db = await createOutlineTestDatabase(process.env.OUTLINE_TEST_SCHEMA_PREFIX ?? "outline_edit_ui");
const origin = `http://localhost:${process.env.OUTLINE_TEST_PORT ?? "3940"}`;
const screenshots = process.env.OUTLINE_EDIT_SCREENSHOTS;
const dbEnv = {
  DATABASE_URL: db.url,
  OUTLINE_DATABASE_URL: db.url,
  OUTLINE_DIRECT_URL: db.url,
  DATABASE_SCHEMA: db.schema,
  OUTLINE_DATABASE_SCHEMA: db.schema,
};
const server = spawn(process.execPath, [
  createRequire(import.meta.url).resolve("next/dist/bin/next"),
  "start", "--port", new URL(origin).port, "--hostname", "127.0.0.1",
], {
  cwd: fileURLToPath(new URL("../../", import.meta.url)),
  env: {
    ...process.env, ...dbEnv, ACCOUNT_DATABASE_URL: "", ACCOUNT_DATABASE_SCHEMA: "", AUTH_COOKIE_DOMAIN: "",
    NEXT_PUBLIC_ACCOUNT_URL: "", BETTER_AUTH_URL: origin, NODE_ENV: "production",
    BETTER_AUTH_SECRET: "outline-edit-ui-test-secret-at-least-32-characters",
  },
  stdio: ["ignore", "pipe", "pipe"],
});
let logs = "";
server.stdout.on("data", (chunk) => { logs += chunk; });
server.stderr.on("data", (chunk) => { logs += chunk; });
let browser, prisma;

try {
  for (let attempt = 0; ; attempt++) {
    try {
      if ((await fetch(origin + "/login")).ok) break;
    } catch { }
    if (server.exitCode !== null || attempt >= 100) throw Error(logs || "OpenOutline did not start.");
    await new Promise((resolve) => setTimeout(resolve, 100));
  }

  Object.assign(process.env, dbEnv);
  ({ prisma } = await import("../../lib/prisma.ts"));
  const { outlineCreateNote, outlineEditNote, outlineUpdateNote } = await import("../../lib/mcp.ts");
  if (screenshots) await mkdir(screenshots, { recursive: true });
  const auth = await request.newContext();
  let user, storageState;
  try {
    const signup = await auth.post(origin + "/api/auth/sign-up/email", {
      headers: { origin },
      data: { email: randomUUID() + "@example.test", password: "test-password-only", name: "Outline verification" },
    });
    assert.equal(signup.status(), 200);
    ({ user } = await signup.json());
    storageState = await auth.storageState();
  } finally {
    await auth.dispose();
  }
  browser = await chromium.launch();

  for (const width of [1280, 390]) {
    for (const theme of ["light", "dark"]) {
      const context = await browser.newContext({
        storageState,
        viewport: { width, height: width === 390 ? 844 : 800 },
        isMobile: width === 390,
        hasTouch: width === 390,
        colorScheme: theme,
        reducedMotion: "reduce",
      });
      const page = await context.newPage();
      page.setDefaultTimeout(15_000);
      const errors = [];
      let blockedStyles = 0;
      page.on("pageerror", (error) => errors.push(error.message));
      page.on("console", (message) => {
        const text = message.text();
        // TipTap and Radix inject inline styles. The production CSP blocks them.
        if (text.startsWith("Applying inline style violates") && text.includes("style-src-elem")) {
          blockedStyles++;
        } else if (message.type() === "error" || /hydrat|did not match/i.test(text)) {
          errors.push(text);
        }
      });

      const agentEdit = async (title) => {
        const note = await outlineCreateNote(user.id, { title, body: "Original text." });
        await outlineEditNote(user.id, "example-ai-connection", {
          tool: "outline_append_to_note",
          input: { id: note.id, revision: note.revision, operationId: randomUUID(), markdown: "AI addition." },
        });
        return note.id;
      };
      const options = page.getByRole("button", { name: "Note options", exact: true }).filter({ visible: true });
      const openActivity = async () => {
        await options.click();
        await page.getByRole(width === 390 ? "button" : "menuitem", { name: "AI edits", exact: true }).click();
        const dialog = page.getByRole("dialog", { name: "AI edits", exact: true });
        await dialog.getByText("example-ai-connection", { exact: true }).waitFor();
        const box = await dialog.boundingBox();
        assert.ok(box && box.x >= 0 && box.x + box.width <= width + 1, "Dialog fits the viewport.");
        return dialog;
      };
      const shot = (state) => screenshots && page.screenshot({
        path: join(screenshots, `impl-3D-${state}-${width}-${theme}.png`),
        animations: "disabled",
      });

      const currentId = await agentEdit("Meeting notes");
      await page.goto(origin + "/?note=" + currentId);
      await page.waitForFunction((mode) => document.documentElement.classList.contains(mode), theme);
      const editor = page.locator('[contenteditable="true"][aria-label="Note text"]');
      await editor.getByText("AI addition.").waitFor();
      let dialog = await openActivity();
      await dialog.getByText("Appended Markdown.", { exact: true }).waitFor();
      await shot("activity");
      await dialog.getByRole("button", { name: "Undo", exact: true }).click();
      await dialog.getByText("AI edit undone.", { exact: true }).waitFor();
      await dialog.getByText("Restored the earlier note text.", { exact: true }).waitFor();
      await shot("undo");
      const undone = await prisma.note.findUniqueOrThrow({ where: { id: currentId } });
      assert.equal(undone.body, "Original text.");
      assert.equal(undone.revision, 2);
      const receipt = await prisma.noteEditReceipt.findFirstOrThrow({ where: { noteId: currentId, source: "web" } });
      assert.equal(receipt.previousRevision, 1);
      assert.equal(receipt.revision, 2);
      await dialog.getByRole("button", { name: "Close", exact: true }).click();
      await dialog.waitFor({ state: "hidden" });
      await editor.getByText("Original text.", { exact: true }).waitFor();
      assert.equal(await editor.getByText("AI addition.").count(), 0);
      await page.waitForFunction(() => document.activeElement?.getAttribute("aria-label") === "Note options");

      const staleId = await agentEdit("Edited meeting notes");
      await page.goto(origin + "/?note=" + staleId);
      dialog = await openActivity();
      await outlineUpdateNote(user.id, { id: staleId, revision: 1, body: "A newer edit." });
      await dialog.getByRole("button", { name: "Undo", exact: true }).click();
      await dialog.getByText("This note changed after the AI edit.", { exact: true }).waitFor();
      await shot("stale");
      assert.equal(await prisma.noteEditReceipt.count({ where: { noteId: staleId } }), 1);
      await dialog.getByRole("button", { name: "Open earlier version as a copy", exact: true }).click();
      await dialog.waitFor({ state: "hidden" });
      await editor.getByText("Original text.", { exact: true }).waitFor();
      const title = page.getByRole("textbox", { name: "Note title", exact: true }).filter({ visible: true });
      assert.equal(await title.inputValue(), "Edited meeting notes (earlier version)");
      const original = await prisma.note.findUniqueOrThrow({ where: { id: staleId } });
      assert.equal(original.body, "A newer edit.");
      assert.equal(original.revision, 2);
      const copy = await prisma.note.findFirstOrThrow({ where: { ownerId: user.id, title: await title.inputValue() } });
      assert.equal(copy.body, "Original text.");
      assert.notEqual(copy.id, staleId);
      assert.deepEqual(errors, [], "Expected no browser errors or hydration warnings.");
      console.log(`OpenOutline AI edits at ${width}px, ${theme}: list, undo, stale conflict and copy passed. Blocked styles: ${blockedStyles}.`);
      await context.close();
      await prisma.note.deleteMany({ where: { ownerId: user.id } });
    }
  }
} finally {
  await browser?.close();
  if (server.exitCode === null) {
    server.kill();
    await once(server, "exit");
  }
  await prisma?.$disconnect();
  await db.close();
}
