import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createServer } from "node:net";
import { once } from "node:events";
import { createRequire } from "node:module";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium, devices, request } from "playwright";
import { formatNoteMarkdown } from "../../lib/note-portability.ts";
import { createOutlineTestDatabase } from "../helpers/database.mjs";
import { openNoteOptions } from "../helpers/note-options.mjs";

const listener = createServer().listen(Number(process.env.OUTLINE_TEST_PORT ?? 0));
await once(listener, "listening");
const { port } = listener.address();
await new Promise((resolve) => listener.close(resolve));
const db = await createOutlineTestDatabase("impl_1e");
const origin = `http://localhost:${port}`;
const server = spawn(process.execPath, [
  createRequire(import.meta.url).resolve("next/dist/bin/next"), "start", "-p", String(port),
], {
  cwd: fileURLToPath(new URL("../../", import.meta.url)),
  env: {
    ...process.env,
    DATABASE_URL: db.url,
    DATABASE_SCHEMA: db.schema,
    OUTLINE_DATABASE_URL: db.url,
    OUTLINE_DATABASE_SCHEMA: db.schema,
    ACCOUNT_DATABASE_URL: "",
    ACCOUNT_DATABASE_SCHEMA: "",
    NEXT_PUBLIC_ACCOUNT_URL: "",
    AUTH_COOKIE_DOMAIN: "",
    AUTH_COOKIE_PREFIX: "open-outline",
    BETTER_AUTH_URL: origin,
    BETTER_AUTH_SECRET: "outline-import-test-secret-at-least-32-characters",
    NODE_ENV: "production",
  },
  stdio: ["ignore", "pipe", "pipe"],
});
let logs = "";
server.stdout.on("data", (chunk) => { logs += chunk; });
server.stderr.on("data", (chunk) => { logs += chunk; });
let browser;

try {
  for (let attempt = 0; ; attempt++) {
    if (await fetch(origin + "/login").then((response) => response.ok, () => false)) break;
    if (attempt === 99 || server.exitCode !== null) throw new Error(logs);
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  browser = await chromium.launch({ headless: true });
  const principal = async (mobile = false) => {
    const context = await browser.newContext({
      ...(mobile ? devices["Pixel 7"] : { viewport: { width: 1440, height: 1000 } }),
      reducedMotion: "reduce",
    });
    const signup = await context.request.post(origin + "/api/auth/sign-up/email", {
      data: { email: randomUUID() + "@example.test", password: "test-password-only", name: "Portability test" },
      headers: { origin },
    });
    assert.equal(signup.status(), 200, await signup.text());
    const { user } = await signup.json();
    // Visiting the app creates the Outline profile for this local account.
    const page = await context.newPage();
    await page.goto(origin);
    await page.getByRole("textbox", { name: "Note title", exact: true }).filter({ visible: true }).waitFor();
    return { context, page, id: user.id };
  };
  const owner = await principal();
  const other = await principal(true);
  const folderId = randomUUID();
  await db.pool.query(
    'INSERT INTO "Folder" (id, name, "nameKey", "ownerId", "updatedAt") VALUES ($1, $2, $3, $4, NOW())',
    [folderId, "Research", "research", owner.id],
  );
  const markdown = "# Project plan\n\n- [x] Parent\n  - [ ] Child\n";
  const files = [{ name: "plan.md", content: markdown }];
  const upload = (context, data, source = origin) => context.post(origin + "/api/import/markdown", {
    data: { mode: "import", folderId, files, ...data },
    headers: { origin: source },
    maxRedirects: 0,
  });
  const anonymous = await request.newContext();
  const redirect = await upload(anonymous);
  assert.equal(redirect.status(), 307);
  assert.match(redirect.headers().location, /^\/login\?/);
  const expired = await request.newContext({ extraHTTPHeaders: { cookie: "open-outline.session_token=invalid" } });
  assert.equal((await upload(expired)).status(), 401);
  await expired.dispose();
  await anonymous.dispose();
  assert.equal((await upload(owner.context.request, {}, "https://foreign.example")).status(), 403);
  for (const mode of ["preview", "import", "copy"]) {
    assert.equal((await upload(other.context.request, { mode, operationId: randomUUID() })).status(), 404);
  }
  assert.equal((await upload(owner.context.request, { files: [{ name: "large.md", content: "x".repeat(80_001) }] })).status(), 413);
  assert.equal((await upload(owner.context.request, { files: [{ name: "large.md", content: "x".repeat(4 * 1024 * 1024) }] })).status(), 413);
  const maxBody = "日".repeat(80_000);
  const maxFiles = [{ name: "max.md", content: formatNoteMarkdown("Limit test", maxBody, true) }];
  const maxPreview = await upload(owner.context.request, { mode: "preview", files: maxFiles });
  assert.equal(maxPreview.status(), 200);
  assert.ok((await maxPreview.json()).files[0].bytes > 80_000);
  assert.equal((await upload(owner.context.request, { files: maxFiles })).status(), 200);
  const savedLimit = await db.pool.query(
    'SELECT body FROM "Note" WHERE title = $1 AND "ownerId" = $2', ["Limit test", owner.id],
  );
  assert.equal(savedLimit.rows[0].body, maxBody);

  const search = owner.page.getByRole("searchbox", { name: "Search notes" }).filter({ visible: true });
  const fixtures = [
    { name: "percent.md", content: "# Project Percent\n\nProgress: 50% complete." },
    { name: "underscore.md", content: "# Project_under\n\nLiteral underscore." },
    { name: "backslash.md", content: "# Project Backslash\n\n```\nC:\\home\n```" },
    { name: "control.md", content: "# Project Control\n\nProgress: 500 complete. Chome." },
  ];
  assert.equal((await upload(owner.context.request, { files: fixtures })).status(), 200);
  await owner.page.reload();

  process.env.OUTLINE_DATABASE_URL = db.url;
  process.env.OUTLINE_DATABASE_SCHEMA = db.schema;
  const { outlineListNotes } = await import("../../lib/mcp.ts");
  const { prisma } = await import("../../lib/prisma.ts");
  try {
    for (const [query, title] of [["%", "Project Percent"], ["_", "Project_under"], ["\\", "Project Backslash"]]) {
      await search.fill(query);
      const matches = owner.page.getByRole("list", { name: "Notes", exact: true }).getByRole("listitem");
      await matches.getByText(title, { exact: true }).waitFor();
      assert.equal(await matches.count(), 1);
      assert.deepEqual((await outlineListNotes(owner.id, { query })).items.map((note) => note.title), [title]);
      assert.deepEqual((await outlineListNotes(other.id, { query })).items, []);
    }
  } finally {
    await prisma.$disconnect();
  }
  await search.clear();

  const count = async (id) => (await db.pool.query('SELECT count(*)::int AS count FROM "Note" WHERE title = $1 AND "ownerId" = $2', ["Project plan", id])).rows[0].count;
  assert.equal(await count(owner.id), 0);
  assert.equal(await count(other.id), 0);

  const { page } = owner;
  await page.reload();
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.getByRole("button", { name: "Import Markdown" }).click();
  await page.getByLabel("Destination folder").selectOption(folderId);
  const warningFixture = [
    "---\ntags: [example]\n---",
    "# Imported examples",
    "| Key | Value |\n| --- | --- |\n| A | B |",
    "![Sample diagram](https://example.test/diagram.png)",
    "<details>Example</details>",
  ].join("\n\n");
  await page.getByLabel("Markdown files").setInputFiles([
    { name: "example.md", mimeType: "text/markdown", buffer: Buffer.from(warningFixture) },
    { name: "empty.md", mimeType: "text/markdown", buffer: Buffer.from("# Empty example") },
  ]);
  await page.getByRole("button", { name: "Preview files" }).click();
  const warnings = page.getByRole("list", { name: "Import preview" });
  for (const message of ["Tables are imported", "Images are imported", "YAML front matter", "HTML blocks", "no content Outline can import"]) {
    await warnings.getByText(message, { exact: false }).waitFor();
  }
  const screenshotDir = process.env.OUTLINE_TEST_SCREENSHOT_DIR;
  if (screenshotDir) {
    for (const width of [1280, 390]) {
      await page.setViewportSize({ width, height: 900 });
      await page.screenshot({ path: join(screenshotDir, `impl-1E-${width}.png`) });
    }
    await page.setViewportSize({ width: 1440, height: 1000 });
  }
  await page.getByLabel("Markdown files").setInputFiles({
    name: "plan.md", mimeType: "text/markdown", buffer: Buffer.from(markdown),
  });
  await page.getByRole("button", { name: "Preview files" }).click();
  await page.getByRole("list", { name: "Import preview" }).getByText("2 checklist items", { exact: false }).waitFor();
  assert.equal(await count(owner.id), 0);
  await page.getByRole("button", { name: "Import notes", exact: true }).click();
  await page.getByText("Imported 1 note. Skipped 0 duplicates.").waitFor();
  const note = (await db.pool.query('SELECT id, "folderId" FROM "Note" WHERE title = $1 AND "ownerId" = $2', ["Project plan", owner.id])).rows[0];
  assert.equal(note.folderId, folderId);
  const replay = await upload(owner.context.request, { folderId: null });
  assert.deepEqual(await replay.json(), { imported: 0, skipped: 1 });
  await page.getByRole("button", { name: "Preview files" }).click();
  await page.getByRole("list", { name: "Import preview" }).getByText("Duplicate", { exact: false }).waitFor();
  await page.getByRole("button", { name: "Import as copy" }).click();
  await warnings.waitFor({ state: "hidden" });
  assert.equal(await count(owner.id), 2);

  const batch = { mode: "copy", operationId: randomUUID() };
  const results = await Promise.all([upload(owner.context.request, batch), upload(owner.context.request, batch)]);
  assert.deepEqual((await Promise.all(results.map(async (response) => (await response.json()).imported))).sort(), [0, 1]);
  assert.equal(await count(owner.id), 3);

  const independent = await upload(other.context.request, { folderId: null });
  assert.deepEqual(await independent.json(), { imported: 1, skipped: 0 });
  assert.equal(await count(other.id), 1);
  const mixed = { folderId: null, files: [...files, { name: "Second.md", content: "Second note body" }] };
  const mixedPreview = await upload(other.context.request, { ...mixed, mode: "preview" });
  assert.equal(mixedPreview.status(), 200);
  assert.deepEqual((await mixedPreview.json()).files.map(({ title, duplicate }) => [title, duplicate]), [
    ["Project plan", true], ["Second", false],
  ]);
  assert.deepEqual(await (await upload(other.context.request, mixed)).json(), { imported: 1, skipped: 1 });
  const mobileNoteId = (await db.pool.query('SELECT id FROM "Note" WHERE title = $1 AND "ownerId" = $2', ["Project plan", other.id])).rows[0].id;

  for (const [view, id, mobile] of [[page, note.id, false], [other.page, mobileNoteId, true]]) {
    await view.goto(origin + "/?note=" + id);
    const title = view.getByRole("textbox", { name: "Note title", exact: true }).filter({ visible: true });
    await title.fill("Edited plan");
    for (const [format, label] of [["md", "Download Markdown"], ["opml", "Download OPML"]]) {
      const formats = await openNoteOptions(view, { mobile, submenu: "Download" });
      const item = formats.getByRole(mobile ? "button" : "menuitem", { name: label, exact: true });
      const [download] = await Promise.all([
        view.waitForEvent("download"),
        mobile ? item.tap() : item.click(),
      ]);
      assert.equal(download.suggestedFilename(), "Edited plan." + format);
      const content = await readFile(await download.path(), "utf8");
      if (format === "md") assert.match(content, /^# Edited plan\n\n- \[x\] Parent\n {2,4}- \[ \] Child/);
      else assert.match(content, /<outline text="Edited plan"><outline text="Parent" _complete="true"><outline text="Child" _complete="false"\/>/);
    }
  }
  console.log("Markdown import authorization, preview, confirmation, duplicate handling, and desktop/mobile downloads passed.");
} finally {
  await browser?.close();
  if (server.exitCode === null) {
    server.kill();
    await once(server, "exit");
  }
  await db.close();
}
