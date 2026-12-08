import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdir } from "node:fs/promises";
import { createRequire } from "node:module";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { createOutlineTestDatabase } from "../helpers/database.mjs";

const db = await createOutlineTestDatabase("impl_3b");
const origin = "http://localhost:3971";
const server = spawn(process.execPath, [
  createRequire(import.meta.url).resolve("next/dist/bin/next"), "start", "-p", "3971", "-H", "localhost",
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
    AUTH_COOKIE_PREFIX: "open-outline",
    BETTER_AUTH_URL: origin,
    BETTER_AUTH_SECRET: "outline-backup-test-secret-at-least-32-characters",
  },
  stdio: ["ignore", "pipe", "pipe"],
});
let logs = "";
server.stdout.on("data", (chunk) => { logs += chunk; });
server.stderr.on("data", (chunk) => { logs += chunk; });
let browser;

try {
  for (let attempt = 0; ; attempt++) {
    if (server.exitCode !== null || attempt === 99) throw new Error(logs);
    if (await fetch(origin + "/login").then((response) => response.ok, () => false)) break;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  browser = await chromium.launch();
  async function principal(name) {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, reducedMotion: "reduce" });
    const signup = await context.request.post(origin + "/api/auth/sign-up/email", {
      data: { email: randomUUID() + "@example.test", password: "backup-test-only", name },
      headers: { origin },
    });
    assert.equal(signup.status(), 200, await signup.text());
    const { user } = await signup.json();
    const page = await context.newPage();
    await page.goto(origin);
    await page.getByRole("textbox", { name: "Note title", exact: true }).filter({ visible: true }).waitFor();
    return { context, page, id: user.id };
  }
  const owner = await principal("Backup source");
  const other = await principal("Backup recipient");
  const [folder, existingFolder, active, trash, missing] = Array.from({ length: 5 }, () => randomUUID());
  const query = (sql, args) => db.pool.query(sql, args).then(({ rows }) => rows);
  const items = (table, ownerId) => query(`SELECT * FROM "${table}" WHERE "ownerId" = $1`, [ownerId]);
  for (const [id, name, ownerId] of [[folder, "Research", owner.id], [existingFolder, "RESEARCH", other.id]]) {
    await query('INSERT INTO "Folder" (id, name, "nameKey", "ownerId", "updatedAt") VALUES ($1, $2, $3, $4, NOW())',
      [id, name, name.toLowerCase(), ownerId]);
  }
  await query(`INSERT INTO "Note" (id, title, body, color, "sortOrder", "ownerId", "folderId", "updatedAt")
    VALUES ($1, 'Project plan', '- [x] Draft', 'purple', 10, $4, $3, NOW()),
           ($2, 'Unfiled idea', 'Idea', 'blue', 11, $4, NULL, NOW())`, [active, missing, folder, owner.id]);
  await query(`INSERT INTO "NoteTrash" (id, "noteId", title, body, color, "sortOrder", "ownerId", "folderId", "createdAt", "updatedAt")
    VALUES ($1, $2, 'Old plan', 'Old', 'coral', 12, $3, $4, NOW(), NOW())`, [randomUUID(), trash, owner.id, folder]);
  await query(`UPDATE "NotesProfile" SET "colorMode" = 'dark', "accentColor" = 'purple' WHERE id = $1`, [owner.id]);

  async function exportBackup(principal) {
    const response = await principal.context.request.get(origin + "/api/export");
    assert.equal(response.status(), 200);
    return response.json();
  }
  const archive = await exportBackup(owner);
  const upload = (context, data, { mode = "preview", operationId, appearance = false, source = origin } = {}) =>
    context.request.post(`${origin}/api/import/backup?mode=${mode}&appearance=${appearance}`, {
      data: typeof data === "string" ? data : JSON.stringify(data),
      headers: { origin: source, "Content-Type": "application/json", ...(operationId ? { "X-Restore-Operation": operationId } : {}) },
    });
  const result = async (uploadPromise) => {
    const response = await uploadPromise;
    assert.equal(response.status(), 200, await response.text() + "\n" + logs);
    return response.json();
  };
  const anonymous = await browser.newContext();
  assert.equal((await upload(anonymous, archive)).status(), 401);
  await anonymous.close();
  assert.equal((await upload(owner.context, archive, { source: "https://foreign.example" })).status(), 403);
  for (const invalid of ["{", { ...archive, version: 2 }, { ...archive, notes: [archive.notes[0], archive.notes[0]] },
    { ...archive, folders: [{ ...archive.folders[0], name: null }] },
    { ...archive, notes: [{ ...archive.notes[0], ownerId: other.id }] },
    { ...archive, deletedNotes: [{ ...archive.deletedNotes[0], deletedAt: "yesterday" }] }]) {
    assert.equal((await upload(owner.context, invalid)).status(), 422);
  }
  const largeBackup = " ".repeat(11 * 1024 * 1024) + JSON.stringify(archive);
  await result(upload(owner.context, largeBackup));
  const oversized = await upload(owner.context, " ".repeat(32 * 1024 * 1024 + 1));
  assert.equal(oversized.status(), 413);
  assert.match((await oversized.json()).error, /32 MiB/);
  assert.equal((await upload(owner.context, archive, { mode: "confirm" })).status(), 409);

  const same = await result(upload(owner.context, archive));
  assert.deepEqual(same.summary, {
    folders: { added: 0, existing: 1 }, notes: { added: 0, existing: 3 },
    trash: { added: 0, existing: 1 }, missingFolders: 0,
  });
  await result(upload(owner.context, archive, { mode: "confirm", operationId: same.operationId }));
  await query('DELETE FROM "Note" WHERE id = $1', [missing]);
  const recovery = await result(upload(owner.context, archive));
  assert.equal(recovery.summary.notes.added, 1);
  await result(upload(owner.context, archive, { mode: "confirm", operationId: recovery.operationId }));
  assert.ok((await items("Note", owner.id)).some((note) => note.id === missing));

  const portable = structuredClone(archive);
  portable.notes.find((note) => note.id === missing).folderId = randomUUID();
  const cross = await result(upload(other.context, portable));
  assert.deepEqual(cross.summary, {
    folders: { added: 0, existing: 1 }, notes: { added: 3, existing: 0 },
    trash: { added: 1, existing: 0 }, missingFolders: 1,
  });
  assert.equal((await items("Note", other.id)).length, 1);
  assert.equal((await upload(owner.context, portable, { mode: "confirm", operationId: cross.operationId })).status(), 409);
  assert.equal((await upload(other.context, archive, { mode: "confirm", operationId: cross.operationId })).status(), 409);

  // The same confirmation can arrive twice, even while the first one is in progress.
  const confirm = () => result(upload(other.context, portable, { mode: "confirm", operationId: cross.operationId }));
  const [first, second] = await Promise.all([confirm(), confirm()]);
  assert.deepEqual(first, second);
  assert.equal(first.settings.colorMode, "auto");
  const recipient = await exportBackup(other);
  const restored = recipient.notes.find((note) => note.title === "Project plan");
  assert.notEqual(restored.id, active);
  assert.equal(restored.folderId, existingFolder);
  assert.equal(restored.body, "- [x] Draft");
  assert.equal(restored.color, "purple");
  const unfiled = recipient.notes.find((note) => note.title === "Unfiled idea");
  assert.equal(unfiled.folderId, null);
  assert.ok(restored.sortOrder > 0 && unfiled.sortOrder > restored.sortOrder);
  assert.equal(recipient.notes.length, 4);
  assert.ok(recipient.notes.every((note) => !archive.notes.some(({ id }) => id === note.id)));
  assert.equal(recipient.deletedNotes.length, 1);
  assert.equal(recipient.deletedNotes[0].folderId, existingFolder);
  assert.equal(recipient.deletedNotes[0].color, "coral");
  assert.notEqual(recipient.deletedNotes[0].noteId, trash);
  assert.equal((await exportBackup(owner)).notes.find((note) => note.id === active).folderId, folder);

  await other.page.goto(origin + "/?note=" + active);
  assert.equal(await other.page.getByRole("textbox", { name: "Note title", exact: true }).filter({ visible: true }).count(), 0);

  const appearanceOnly = { ...archive, folders: [], notes: [], deletedNotes: [] };
  const collisionId = recipient.notes.find((note) => note.title === "Welcome to Notes").id;
  const collisionArchive = { ...appearanceOnly, notes: [{
    ...archive.notes[0], id: collisionId, title: "Collision recovery", folderId: null,
  }] };
  const collisionPreview = await result(upload(owner.context, collisionArchive));
  assert.equal(collisionPreview.summary.notes.added, 1);
  await result(upload(owner.context, collisionArchive, { mode: "confirm", operationId: collisionPreview.operationId }));
  const recoveredCollision = (await exportBackup(owner)).notes.find((note) => note.title === "Collision recovery");
  assert.notEqual(recoveredCollision.id, collisionId);
  assert.equal((await exportBackup(other)).notes.find((note) => note.id === collisionId).title, "Welcome to Notes");

  const appearancePreview = await result(upload(other.context, appearanceOnly));
  const appearance = await result(upload(other.context, appearanceOnly,
    { mode: "confirm", operationId: appearancePreview.operationId, appearance: true }));
  assert.equal(appearance.settings.colorMode, "dark");

  // A replay after a user deletes a restored note must not put it back.
  await query('DELETE FROM "Note" WHERE id = $1', [restored.id]);
  assert.deepEqual((await confirm()).summary, cross.summary);
  assert.ok(!(await items("Note", other.id)).some((note) => note.title === "Project plan"));

  const screenshotDir = process.env.OUTLINE_BACKUP_SCREENSHOTS;
  if (screenshotDir) await mkdir(screenshotDir, { recursive: true });
  const sample = JSON.stringify({
    ...portable,
    notes: [...portable.notes, { ...portable.notes[0], id: randomUUID(), title: "Recovered note" }],
    folders: [...portable.folders, { ...portable.folders[0], id: randomUUID(), name: "Archive" }],
  }, null, 2);
  for (const width of [1280, 390]) {
    for (const theme of ["light", "dark"]) {
      await query('UPDATE "NotesProfile" SET "colorMode" = $1 WHERE id = $2', [theme, owner.id]);
      const page = owner.page;
      await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
      await page.reload();
      if (width === 390) await page.getByRole("button", { name: "Open OpenOutline navigation", exact: true }).click();
      await page.getByRole("button", { name: "Settings", exact: true }).filter({ visible: true }).click();
      await page.getByRole("button", { name: "Restore from backup" }).click();
      await page.getByLabel("OpenOutline JSON backup").setInputFiles({
        name: "openoutline-backup.json", mimeType: "application/json", buffer: Buffer.from(sample),
      });
      await page.getByRole("button", { name: "Preview restore" }).click();
      await page.getByRole("region", { name: "Restore preview" }).waitFor();
      assert.equal(await page.getByLabel("Also restore appearance").isChecked(), false);
      if (screenshotDir) await page.screenshot({ path: join(screenshotDir, `impl-3B-${width}-${theme}.png`) });
      if (width === 390 && theme === "dark") {
        const [confirmation] = await Promise.all([
          page.waitForResponse((response) => response.url().includes("/api/import/backup?mode=confirm")),
          page.getByRole("button", { name: "Confirm restore" }).click(),
        ]);
        assert.equal(confirmation.status(), 200, await confirmation.text() + "\n" + logs);
        await page.getByRole("region", { name: "Restore complete" }).waitFor();
        assert.ok((await items("Note", owner.id)).some((note) => note.title === "Recovered note"));
      }
    }
  }
  console.log("OpenOutline backup validation, ownership, Trash, appearance, retry, limits, and desktop/mobile UI passed.");
} finally {
  await browser?.close();
  if (server.exitCode === null) {
    server.kill();
    await once(server, "exit");
  }
  await db.close();
}
