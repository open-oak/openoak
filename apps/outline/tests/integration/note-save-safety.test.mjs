import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdir } from "node:fs/promises";
import { createRequire } from "node:module";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createMcpHandler } from "mcp-handler";
import { chromium } from "playwright";
import { createOutlineTestDatabase } from "../helpers/database.mjs";

const db = await createOutlineTestDatabase(process.env.OUTLINE_TEST_SCHEMA_PREFIX ?? "impl_1a");
const port = process.env.OUTLINE_TEST_PORT ?? "3900";
const origin = `http://localhost:${port}`;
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
  BETTER_AUTH_SECRET: "outline-save-safety-test-secret-only",
  NODE_ENV: "production",
  TZ: "Pacific/Kiritimati",
};

let server, browser, prisma;
let logs = "";
const screenshots = process.env.OUTLINE_TEST_SCREENSHOTS;
const elapsed = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const body = (page) => page.locator('[contenteditable="true"][aria-label="Note text"]');
const conflict = (page) => page.getByText("This note changed in another window.", { exact: true });
const visibleTitle = (page) => page.getByRole("textbox", { name: "Note title", exact: true }).filter({ visible: true });
const openNoteOptions = (page) => page.getByRole("button", { name: "Note options", exact: true }).filter({ visible: true }).click();

async function save(page, text) {
  const request = page.waitForResponse((response) =>
    response.request().method() === "POST" && response.request().postData()?.includes('"baseRevision"'));
  await body(page).fill(text);
  await visibleTitle(page).click();
  assert.equal((await request).status(), 200);
}

try {
  Object.assign(process.env, {
    DATABASE_URL: env.DATABASE_URL,
    OUTLINE_DATABASE_URL: env.OUTLINE_DATABASE_URL,
    OUTLINE_DATABASE_SCHEMA: env.OUTLINE_DATABASE_SCHEMA,
  });
  const dbClient = await import("../../lib/prisma.ts");
  prisma = dbClient.prisma;
  const { outlineCreateNote, outlineDeleteNote, outlineGetNote, outlineUpdateNote } = await import("../../lib/mcp.ts");
  const { restoreTrashedNote } = await import("../../lib/note-recovery.ts");
  const { registerOpenOakTools } = await import("../../../mcp/lib/register-tools.ts");
  const mcpHandler = createMcpHandler(registerOpenOakTools, { serverInfo: { name: "save-safety-test", version: "1" } });
  async function callTool(userId, name, args) {
    const protocolVersion = "2026-07-28";
    const request = new Request("https://mcp.openoak.org", {
      method: "POST",
      headers: {
        accept: "application/json",
        "content-type": "application/json",
        "mcp-method": "tools/call",
        "mcp-name": name,
        "mcp-protocol-version": protocolVersion,
      },
      body: JSON.stringify({
        jsonrpc: "2.0", id: 1, method: "tools/call",
        params: {
          name, arguments: args,
          _meta: {
            "io.modelcontextprotocol/protocolVersion": protocolVersion,
            "io.modelcontextprotocol/clientCapabilities": {},
            "io.modelcontextprotocol/clientInfo": { name: "save-safety-test", version: "1" },
          },
        },
      }),
    });
    request.auth = { token: "fixture", clientId: "test", scopes: ["openoak:read", "openoak:write"], extra: { userId } };
    const response = await mcpHandler(request);
    assert.equal(response.status, 200);
    const payload = await response.json();
    assert.ok(payload.result?.structuredContent, JSON.stringify(payload));
    return payload.result.structuredContent;
  }

  server = spawn(process.execPath, [
    createRequire(import.meta.url).resolve("next/dist/bin/next"), "start", "-p", port,
  ], { cwd: fileURLToPath(new URL("../../", import.meta.url)), env, stdio: ["ignore", "pipe", "pipe"] });
  server.stdout.on("data", (chunk) => { logs += chunk; });
  server.stderr.on("data", (chunk) => { logs += chunk; });
  for (let attempt = 0; ; attempt++) {
    if (await fetch(origin + "/login").then((response) => response.ok, () => false)) break;
    if (attempt === 99 || server.exitCode !== null) throw new Error(logs);
    await elapsed(100);
  }

  browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({
    viewport: { width: 1280, height: 900 },
    reducedMotion: "reduce",
    timezoneId: "Pacific/Honolulu",
  });
  context.setDefaultTimeout(15_000);
  await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin });
  const signup = await context.request.post(origin + "/api/auth/sign-up/email", {
    data: { email: randomUUID() + "@example.test", password: "test-password-only", name: "Save safety test" },
    headers: { origin },
  });
  assert.equal(signup.status(), 200, await signup.text());
  const { user: { id: ownerId } } = await signup.json();
  const note = await outlineCreateNote(ownerId, { title: "Save safety", body: "Original text" });
  assert.equal(note.revision, 0);
  // This instant is 9 December on the server and 8 December in the browser.
  await prisma.note.update({
    where: { id: note.id },
    data: { createdAt: new Date("2026-12-08T10:00:00Z") },
  });
  const otherNote = await outlineCreateNote(ownerId, { title: "Another note", body: "Independent" });
  const url = `${origin}/?note=${note.id}`;
  const read = () => outlineGetNote(ownerId, note.id);
  const first = await context.newPage();
  const second = await context.newPage();
  const hydrationErrors = [];
  function recordHydrationError(message) {
    if (/hydrati|server.rendered|#418/i.test(message)) hydrationErrors.push(message);
  }
  for (const page of [first, second]) {
    page.on("pageerror", (error) => recordHydrationError(error.message));
    page.on("console", (message) => {
      if (message.type() === "error") recordHydrationError(message.text());
    });
    page.on("dialog", (dialog) => dialog.accept());
    await page.goto(url);
    await body(page).waitFor();
    await openNoteOptions(page);
    await page.getByRole("menuitem", { name: "Details", exact: true }).click();
    const created = page.getByRole("dialog", { name: "Details" }).getByText("Created", { exact: true });
    await created.locator("..").getByText("8 Dec", { exact: true }).waitFor();
    await page.keyboard.press("Escape");
  }
  assert.deepEqual(hydrationErrors, []);

  await Promise.all([save(first, "First tab version"), save(second, "Second tab version")]);
  await Promise.race([conflict(first).waitFor(), conflict(second).waitFor()]);
  const winner = await read();
  assert.equal(winner.revision, 1);
  assert.match(winner.body, /^(First|Second) tab version$/);
  const loser = winner.body.startsWith("First") ? second : first;
  const localText = winner.body.startsWith("First") ? "Second tab version" : "First tab version";
  assert.equal(await body(loser).innerText(), localText);
  await loser.getByRole("button", { name: "Copy my text" }).click();
  assert.equal(await loser.evaluate(() => navigator.clipboard.readText()), `Save safety\n\n${localText}`);

  await loser.getByRole("button", { name: /Another note/ }).click();
  await loser.getByRole("button", { name: /Save safety/ }).click();
  await conflict(loser).waitFor();
  assert.equal(await body(loser).innerText(), localText);
  await loser.getByRole("button", { name: "Keep my version" }).click();
  await conflict(loser).waitFor({ state: "hidden" });
  await loser.getByText("Saved", { exact: true }).filter({ visible: true }).waitFor();
  const kept = await read();
  assert.equal(kept.body, localText);
  assert.equal(kept.revision, 2);

  const mcp = await callTool(ownerId, "outline_update_note", { id: note.id, expectedUpdatedAt: kept.updatedAt, body: "MCP version" });
  assert.equal(mcp.revision, 3);
  const mcpRead = await callTool(ownerId, "outline_get_note", { id: note.id });
  assert.equal(mcpRead.body, "MCP version");
  assert.equal(mcpRead.revision, mcp.revision);
  await save(loser, "A new local draft");
  await conflict(loser).waitFor();
  assert.equal((await read()).body, "MCP version");
  await assert.rejects(outlineUpdateNote(ownerId, { id: note.id, revision: kept.revision, title: "Stale title" }),
    { code: "conflict", details: { currentUpdatedAt: mcp.updatedAt,
      current: { revision: mcp.revision, title: mcpRead.title, body: mcpRead.body, updatedAt: mcp.updatedAt } } });

  await openNoteOptions(loser);
  await loser.getByRole("menuitem", { name: "Delete note", exact: true }).click();
  const staleDelete = loser.waitForResponse((response) =>
    response.request().method() === "POST" && response.request().postData()?.includes('"draft"'));
  await loser.getByRole("button", { name: "Delete", exact: true }).click();
  assert.equal((await staleDelete).status(), 200);
  await conflict(loser).waitFor();
  assert.equal(await body(loser).innerText(), "A new local draft");
  assert.equal(await prisma.noteTrash.count({ where: { noteId: note.id } }), 0);
  await assert.rejects(outlineDeleteNote(ownerId, { id: note.id, expectedUpdatedAt: kept.updatedAt }), { code: "conflict" });

  await loser.getByRole("button", { name: "Load latest" }).click();
  await conflict(loser).waitFor({ state: "hidden" });
  await body(loser).waitFor();
  assert.equal(await body(loser).innerText(), "MCP version");

  await body(loser).fill("x".repeat(80_001));
  await visibleTitle(loser).click();
  await loser.getByText("A note body has an 80,000 character limit.", { exact: true }).waitFor();
  await loser.getByText("80,000 character limit", { exact: true }).waitFor();
  assert.equal(await body(loser).innerText(), "x".repeat(80_001));
  assert.equal((await read()).revision, mcp.revision);
  const oversized = await callTool(ownerId, "outline_update_note", { id: note.id, revision: mcp.revision, body: "x".repeat(80_001) });
  assert.equal(oversized.error.code, "invalid");
  assert.deepEqual(oversized.error.details, { field: "body", maxLength: 80_000 });
  await body(loser).fill("Shortened draft");
  await loser.getByRole("button", { name: "Try again" }).click();
  await loser.getByText("Saved", { exact: true }).filter({ visible: true }).waitFor();
  const shortened = await read();
  assert.equal(shortened.body, "Shortened draft");
  assert.equal(shortened.revision, mcp.revision + 1);

  const deleted = await callTool(ownerId, "outline_delete_note", { id: note.id, revision: shortened.revision });
  assert.equal(deleted.revision, shortened.revision + 1);
  const trash = await prisma.noteTrash.findUniqueOrThrow({ where: { noteId: note.id } });
  assert.equal(trash.revision, deleted.revision);
  assert.equal(trash.body, shortened.body);
  const restored = await prisma.$transaction((tx) => restoreTrashedNote(tx, ownerId, trash.id));
  assert.equal(restored.revision, deleted.revision + 1);
  await assert.rejects(outlineUpdateNote(ownerId, { id: note.id, revision: shortened.revision, body: "Before Trash" }),
    { code: "conflict" });

  // The actual browser autosave and the agent edit start on the same revision.
  await loser.goto(url);
  await body(loser).waitFor();
  let agentRace;
  const raceSave = async (route) => {
    if (route.request().postData()?.includes('"body":"Browser race."')) {
      agentRace ??= callTool(ownerId, "outline_append_to_note", {
        id: note.id, revision: restored.revision, operationId: "browser-agent-race", markdown: "Agent race.",
      });
    }
    await route.continue();
  };
  await loser.route("**/*", raceSave);
  await save(loser, "Browser race.");
  await loser.unroute("**/*", raceSave);
  assert.ok(agentRace);
  const agentResult = await agentRace;
  const raceWinner = await read();
  assert.equal(raceWinner.revision, restored.revision + 1);
  if (agentResult.error) {
    assert.equal(agentResult.error.code, "conflict");
    assert.equal(agentResult.error.details.current.revision, raceWinner.revision);
    assert.equal(raceWinner.body, "Browser race.");
  } else {
    assert.equal(agentResult.status, "applied");
    assert.equal(raceWinner.body, shortened.body + "\n\nAgent race.");
    await conflict(loser).waitFor();
    assert.equal(await body(loser).innerText(), "Browser race.");
  }

  await loser.goto(`${origin}/?note=${otherNote.id}`);
  const rejectSave = async (route) => {
    const request = route.request();
    if (request.method() === "POST" && request.postData()?.includes('"body":"Text kept for Trash"')) {
      await route.abort("failed");
    } else {
      await route.continue();
    }
  };
  await loser.route(origin + "/**", rejectSave);
  await body(loser).fill("Text kept for Trash");
  await visibleTitle(loser).click();
  await loser.getByText("Could not save note. Check your connection and try again.").waitFor();
  await loser.unroute(origin + "/**", rejectSave);
  await openNoteOptions(loser);
  await loser.getByRole("menuitem", { name: "Delete note", exact: true }).click();
  await loser.getByRole("button", { name: "Delete", exact: true }).click();
  await loser.getByRole("button", { name: /Another note/ }).waitFor({ state: "hidden" });
  const draftSnapshot = await prisma.noteTrash.findUniqueOrThrow({ where: { noteId: otherNote.id } });
  assert.equal(draftSnapshot.body, "Text kept for Trash");
  assert.equal(draftSnapshot.revision, otherNote.revision + 1);

  const storageState = await context.storageState();
  await context.close();
  if (screenshots) {
    await mkdir(screenshots, { recursive: true });
    for (const width of [1280, 390]) {
      for (const colorScheme of ["light", "dark"]) {
        const view = await browser.newContext({
          viewport: { width, height: 900 }, colorScheme, storageState, reducedMotion: "reduce",
        });
        const page = await view.newPage();
        await page.goto(url);
        await body(page).waitFor();
        const current = await read();
        await outlineUpdateNote(ownerId, {
          id: note.id, revision: current.revision, body: "Version saved from another window.",
        });
        await save(page, "My draft is still here. I can load the latest version, keep this draft, or copy it.");
        await conflict(page).waitFor();
        await page.screenshot({ path: join(screenshots, `impl-1A-${width}-${colorScheme}.png`) });
        await view.close();
      }
    }
  }
  console.log("Outline save safety integration passed");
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
