import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { createRequire } from "node:module";
import { setTimeout as delay } from "node:timers/promises";
import pg from "pg";
import { chromium, devices } from "playwright";

const testUrl = process.env.TODO_TEST_DATABASE_URL || process.env.SUITE_TEST_DATABASE_URL;
if (!testUrl) throw new Error("Set TODO_TEST_DATABASE_URL or SUITE_TEST_DATABASE_URL to a disposable PostgreSQL database.");

const schema = `quick_add_${randomUUID().replaceAll("-", "")}`;
const database = new URL(testUrl);
database.searchParams.delete("schema");
const admin = new pg.Pool({ connectionString: database.href });
database.searchParams.set("schema", schema);

const port = process.env.TODO_QUICK_ADD_TEST_PORT || "3498";
const origin = `http://localhost:${port}`;
const cwd = new URL("../../", import.meta.url);
const require = createRequire(import.meta.url);
const env = {
  ...process.env,
  DATABASE_URL: database.href,
  DATABASE_SCHEMA: schema,
  TODO_DATABASE_URL: database.href,
  TODO_DATABASE_SCHEMA: schema,
  TODO_DIRECT_URL: database.href,
  ACCOUNT_DATABASE_URL: "",
  ACCOUNT_DATABASE_SCHEMA: schema,
  AUTH_COOKIE_DOMAIN: "",
  BETTER_AUTH_URL: origin,
  BETTER_AUTH_SECRET: "todo-quick-add-browser-test-only-secret",
  NODE_ENV: "production",
};

let server;
let browser;
let logs = "";
try {
  await admin.query(`CREATE SCHEMA "${schema}"`);
  execFileSync("npm", ["run", "migrate:deploy"], { cwd, env, stdio: "inherit" });
  server = spawn(process.execPath, [require.resolve("next/dist/bin/next"), "start", "--hostname", "127.0.0.1", "--port", port], { cwd, env });
  server.stdout.on("data", (data) => { logs += data; });
  server.stderr.on("data", (data) => { logs += data; });

  for (let attempt = 0; ; attempt++) {
    const ready = await fetch(origin + "/health").catch(() => null);
    if (ready?.ok) break;
    if (attempt === 99 || server.exitCode !== null) throw new Error("Todo did not start.");
    await delay(100);
  }

  browser = await chromium.launch();
  const context = await browser.newContext(devices["Pixel 7"]);
  const page = await context.newPage();
  const email = "quick-add@example.test";
  const password = "test-password-only";
  const signUp = await context.request.post(origin + "/api/auth/sign-up/email", {
    headers: { origin },
    data: { email, password, name: "Quick Add Tester" },
  });
  assert.equal(signUp.status(), 200, await signUp.text());
  await context.clearCookies();

  await admin.query(`INSERT INTO "${schema}"."TodoProfile" (id, "updatedAt") VALUES ('other-user', now())`);
  await admin.query(`INSERT INTO "${schema}"."List" (id, name, "ownerId", "updatedAt")
    VALUES ('private-list', 'Private list', 'other-user', now())`);

  const taskTitle = "Read <b>this</b> & https://example.test";
  await page.goto(origin + "/?" + new URLSearchParams({ add: taskTitle, list: "private-list" }));
  await page.waitForURL(/\/login\?/);
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();

  const dialog = page.getByRole("dialog", { name: "New task" });
  await dialog.getByText("List unavailable. Add this task to Tasks.").waitFor();
  assert.equal(await dialog.getByLabel("Task title").inputValue(), taskTitle);
  assert.equal(await dialog.locator("b").count(), 0);
  assert.equal(new URL(page.url()).search, "");
  const tasks = () => admin.query(`SELECT t.title, l.kind FROM "${schema}"."Task" t JOIN "${schema}"."List" l ON t."listId" = l.id`);
  assert.equal((await tasks()).rowCount, 0);

  await dialog.getByRole("button", { name: "Add task", exact: true }).click();
  await page.waitForURL("**/tasks");
  await page.getByText(taskTitle, { exact: true }).waitFor();
  assert.deepEqual((await tasks()).rows, [{ title: taskTitle, kind: "DEFAULT" }]);

  const manifest = await (await context.request.get(origin + "/manifest.webmanifest")).json();
  const share = manifest.share_target;
  assert.equal(share.method, "GET");
  const shareUrl = new URL(share.action, origin);
  shareUrl.search = new URLSearchParams({ [share.params.text]: "Read", [share.params.url]: "https://example.test" });
  await page.goto(shareUrl.href);
  await dialog.waitFor();
  assert.equal(await dialog.getByLabel("Task title").inputValue(), "Read https://example.test");
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  await dialog.waitFor({ state: "hidden" });
  assert.equal((await tasks()).rowCount, 1);

  await page.goto(origin + "/?add=Another+task&list=unknown-list");
  await dialog.getByText("List unavailable. Add this task to Tasks.").waitFor();
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();

  await page.goto(new URL(manifest.shortcuts.find((item) => item.name === "New task").url, origin).href);
  await dialog.waitFor();
  assert.equal(await dialog.getByLabel("Task title").inputValue(), "");
  assert.equal(await dialog.getByRole("button", { name: "Add task", exact: true }).isDisabled(), true);
  console.log("Passed Todo quick-add sign-in, save, share, cancel and launcher checks.");
} catch (error) {
  console.error(logs);
  throw error;
} finally {
  if (browser) await browser.close();
  if (server?.exitCode === null) {
    server.kill("SIGTERM");
    await once(server, "exit");
  }
  await admin.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
  await admin.end();
}
