import { execFileSync, spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdir, readFile, readdir } from "node:fs/promises";
import { createRequire } from "node:module";
import { createServer } from "node:net";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { chromium } from "playwright";

const root = fileURLToPath(new URL("../", import.meta.url));
const require = createRequire(import.meta.url);
const apps = ["todo", "kanban", "outline", "account"];
const widths = [390, 820, 1280];
const modes = ["light", "dark"];
const identity = {
  name: "Riley Morgan",
  email: "riley@example.test",
  password: `Ui7-${randomUUID()}`,
};
const stillStyles = `
  *, *::before, *::after {
    animation-duration: 0s !important;
    transition-duration: 0s !important;
    scroll-behavior: auto !important;
    caret-color: transparent !important;
  }
  nextjs-portal { display: none !important; }
`;
const testDate = new Date("2026-06-15T12:00:00Z");
const todoTasks = ["Draft the project brief", "Review the accessibility checklist", "Send the release notes"];
const kanbanCards = ["Collect feedback", "Update the onboarding guide", "Publish the checklist"];
const noteTitle = "Project kickoff";
const noteBody = "Confirm the scope, assign owners, and prepare the first review.";

const stop = new AbortController();
for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => stop.abort(new Error(`Interrupted by ${signal}.`)));
}

async function pngFiles(directory) {
  const files = await readdir(directory, { recursive: true, withFileTypes: true });
  return new Set(files.filter((file) => file.isFile() && file.name.endsWith(".png"))
    .map((file) => path.relative(directory, path.join(file.parentPath, file.name))));
}

async function compare(first, second) {
  const [a, b] = await Promise.all([pngFiles(first), pngFiles(second)]);
  const names = [...new Set([...a, ...b])].sort();
  if (!names.length) throw new Error("No PNG screenshots to compare.");
  let changed = 0;
  let missing = 0;
  for (const name of names) {
    if (!a.has(name) || !b.has(name)) {
      console.log(`${name}  missing from ${a.has(name) ? second : first}`);
      missing++;
      continue;
    }
    const [left, right] = await Promise.all([
      readFile(path.join(first, name)),
      readFile(path.join(second, name)),
    ]);
    const identical = left.equals(right);
    if (!identical) changed++;
    const sizeChange = (100 * Math.abs(left.length - right.length) / (Math.max(left.length, right.length) || 1));
    console.log(`${name}  ${identical ? "identical" : "changed"}  ${sizeChange.toFixed(3)}% size difference (${left.length} → ${right.length} bytes)`);
  }
  console.log(`${names.length - changed - missing}/${names.length} byte-identical, ${changed} changed, ${missing} missing. PNG file sizes are a fallback for pixel comparison.`);
  if (missing) process.exitCode = 1;
}

async function findPort() {
  for (let port = 3910; port <= 3919; port++) {
    const probe = createServer();
    const available = await new Promise((resolve, reject) => {
      probe.once("error", (error) => error.code === "EADDRINUSE" ? resolve(false) : reject(error));
      probe.listen(port, "127.0.0.1", () => probe.close(() => resolve(true)));
    });
    if (available) return port;
  }
  throw new Error("No loopback port available in 3910–3919.");
}

function runChild(command, args, cwd, env) {
  stop.signal.throwIfAborted();
  const child = spawn(command, args, {
    cwd, env, detached: true, stdio: ["ignore", "pipe", "pipe"],
  });
  let logs = "";
  let verificationUrl;
  for (const stream of [child.stdout, child.stderr]) {
    stream.setEncoding("utf8").on("data", (chunk) => {
      logs = (logs + chunk).slice(-16000);
      verificationUrl ??= logs.match(/OpenOak verification link: (\S+)\r?\n/)?.[1];
    });
  }
  const done = once(child, "close").then(([code]) => code);
  // A startup error can arrive while a different operation is awaiting the server.
  done.catch(() => {});
  const signalGroup = (signal) => {
    if (!child.pid) return;
    try {
      process.kill(-child.pid, signal);
    } catch (error) {
      if (error.code !== "ESRCH") throw error;
    }
  };
  function terminate() {
    signalGroup("SIGTERM");
  }
  stop.signal.addEventListener("abort", terminate, { once: true });
  return {
    done,
    logs: () => logs.replace(/(OpenOak (?:verification|password reset) link: )\S+/g, "$1[redacted]"),
    verificationUrl: () => verificationUrl,
    async close() {
      stop.signal.removeEventListener("abort", terminate);
      terminate();
      const force = setTimeout(() => signalGroup("SIGKILL"), 4000);
      try {
        await done;
      } finally {
        clearTimeout(force);
      }
    },
    child,
  };
}

async function waitForServer(server, origin) {
  const deadline = Date.now() + 120_000;
  while (Date.now() < deadline) {
    stop.signal.throwIfAborted();
    if (server.child.exitCode !== null || !server.child.pid) break;
    if (server.logs().includes("Ready in")) {
      const response = await fetch(`${origin}/health`, {
        signal: AbortSignal.any([stop.signal, AbortSignal.timeout(5000)]),
      }).catch(() => null);
      if (response?.ok) return;
    }
    await delay(250, undefined, { signal: stop.signal });
  }
  throw new Error("Next.js did not report healthy within the startup window.");
}

function databaseFor(app) {
  const variable = `${app.toUpperCase()}_TEST_DATABASE_URL`;
  const value = process.env[variable] || process.env.SUITE_TEST_DATABASE_URL;
  if (!value) throw new Error(`Set ${variable} or SUITE_TEST_DATABASE_URL to a disposable local PostgreSQL database.`);
  const database = new URL(value);
  if (!["postgresql:", "postgres:"].includes(database.protocol)
    || !["localhost", "127.0.0.1", "[::1]"].includes(database.hostname)
    || database.searchParams.has("host")) {
    throw new Error(`${variable} or SUITE_TEST_DATABASE_URL must point to local PostgreSQL.`);
  }
  database.searchParams.delete("schema");
  return database;
}

async function withApp(app, capture) {
  const port = await findPort();
  const origin = `http://localhost:${port}`;
  const cwd = path.join(root, "apps", app);
  const schema = `ui_${app}_${randomUUID().replaceAll("-", "")}`;
  const database = databaseFor(app);
  const pool = new pg.Pool({ connectionString: database.href, connectionTimeoutMillis: 5000 });
  database.searchParams.set("schema", schema);
  const prefix = app.toUpperCase();
  const env = {
    ...process.env,
    NODE_ENV: "development",
    TZ: "UTC",
    NEXT_TELEMETRY_DISABLED: "1",
    BETTER_AUTH_URL: origin,
    BETTER_AUTH_SECRET: randomUUID(),
    AUTH_COOKIE_DOMAIN: "",
    DATABASE_URL: database.href,
    DIRECT_URL: database.href,
    DATABASE_SCHEMA: schema,
    [`${prefix}_DATABASE_URL`]: database.href,
    [`${prefix}_DIRECT_URL`]: database.href,
    [`${prefix}_DATABASE_SCHEMA`]: schema,
  };
  // Override suite settings in local .env files for the three product apps.
  Object.assign(env, app === "account"
    ? { EMAIL_TRANSPORT: "log", BOTID_ENABLED: "false" }
    : { ACCOUNT_DATABASE_URL: "", ACCOUNT_DATABASE_SCHEMA: "", NEXT_PUBLIC_ACCOUNT_URL: "" });
  let created = false;
  try {
    await pool.query(`CREATE SCHEMA "${schema}"`);
    created = true;
    const migration = runChild("npm", ["run", "migrate:deploy"], cwd, env);
    try {
      if (await migration.done !== 0) throw new Error(`Migration failed.\n${migration.logs()}`);
    } finally {
      await migration.close();
    }

    console.log(`Starting ${app} on ${origin}`);
    const server = runChild(process.execPath, [
      require.resolve("next/dist/bin/next"), "dev", "--hostname", "127.0.0.1", "--port", String(port),
    ], cwd, env);
    try {
      await waitForServer(server, origin);
      await capture(origin, server, pool, schema);
    } catch (error) {
      console.error(server.logs());
      throw error;
    } finally {
      await server.close();
    }
  } finally {
    try {
      if (created) await pool.query(`DROP SCHEMA "${schema}" CASCADE`);
    } finally {
      await pool.end();
    }
  }
}

function button(page, name) {
  return page.getByRole("button", { name, exact: true }).filter({ visible: true });
}

function heading(page, name) {
  return page.getByRole("heading", { name, exact: true });
}

async function visit(page, route, ready) {
  const response = await page.goto(route, { waitUntil: "load", timeout: 90_000 });
  if (!response?.ok()) throw new Error(`${route} returned HTTP ${response?.status()}.`);
  await page.evaluate((css) => {
    const style = document.createElement("style");
    const nonce = document.querySelector("script[nonce]")?.nonce;
    if (nonce) style.nonce = nonce;
    style.textContent = css;
    document.head.append(style);
  }, stillStyles);
  await ready.waitFor();
}

async function authRequest(context, origin, action, data) {
  const response = await context.request.post(`/api/auth/${action}/email`, {
    headers: { origin }, data, timeout: 90_000,
  });
  if (!response.ok()) throw new Error(`${action} returned HTTP ${response.status()}.`);
}

async function seedProduct(app, page, pool, schema) {
  if (app === "todo") {
    // Listing tasks initializes the standalone profile and its default list.
    await visit(page, "/tasks", page.getByPlaceholder("Add a task", { exact: true }));
    const seeded = await pool.query(
      `INSERT INTO "${schema}"."Task" (id, title, "listId", "userId", "createdAt", "updatedAt")
       SELECT fixture.id, fixture.title, list.id, list."ownerId",
         $1::timestamp - fixture.ordinal * interval '1 second', $1::timestamp
       FROM "${schema}"."List" AS list
       CROSS JOIN unnest($2::text[], $3::text[]) WITH ORDINALITY AS fixture(id, title, ordinal)
       WHERE list.kind = 'DEFAULT'`,
      [testDate.toISOString(), todoTasks.map(() => randomUUID()), todoTasks],
    );
    if (seeded.rowCount !== todoTasks.length) throw new Error("Todo did not initialize its default list.");
  } else if (app === "kanban") {
    await visit(page, "/", page.getByRole("region", { name: "Main board kanban board" }));
    const inputs = page.getByPlaceholder("Add a task", { exact: true });
    for (const [index, title] of kanbanCards.entries()) {
      const input = inputs.nth(index);
      await input.fill(title);
      const [saved] = await Promise.all([
        page.waitForResponse((response) =>
          response.request().method() === "POST" && new URL(response.url()).pathname === "/api/kanban/v2/operations",
        { timeout: 90_000 }),
        input.press("Enter"),
      ]);
      if (!saved.ok()) throw new Error(`Kanban failed to save "${title}".`);
      await page.getByText(title, { exact: true }).waitFor();
    }
  } else {
    // Outline creates a welcome note on the first visit. Use it as the fixture.
    await visit(page, "/", button(page, "New note"));
    const seeded = await pool.query(
      `UPDATE "${schema}"."Note" SET title = $1, body = $2, "createdAt" = $3, "updatedAt" = $3`,
      [noteTitle, noteBody, testDate.toISOString()],
    );
    if (seeded.rowCount !== 1) throw new Error("Outline did not initialize its welcome note.");
  }
}

async function blockHotReload(context) {
  // A dev build can finish compiling while a new context opens a route.
  // The runner uses a fixed checkout and does not need live updates.
  await context.routeWebSocket(/\/_next\/hmr(?:\?|$)/, () => {
    // Leave the intercepted socket open without connecting it to Next.
  });
}

async function signUp(browser, app, origin, server, pool, schema) {
  const context = await browser.newContext({ baseURL: origin, viewport: { width: 1280, height: 900 } });
  try {
    await blockHotReload(context);
    await authRequest(context, origin, "sign-up", identity);
    if (app === "account") {
      const deadline = Date.now() + 5000;
      while (!server.verificationUrl() && Date.now() < deadline) {
        await delay(50, undefined, { signal: stop.signal });
      }
      const verification = server.verificationUrl();
      if (!verification) throw new Error("Account did not log a local verification link.");
      const url = new URL(verification);
      if (url.origin !== origin || url.pathname !== "/api/auth/verify-email") {
        throw new Error("Account logged an unexpected verification URL.");
      }
      const verified = await context.request.get(url.href, { maxRedirects: 0, timeout: 90_000 })
        .catch(() => { throw new Error("Could not open the local Account verification link."); });
      if (verified.status() >= 400) throw new Error(`Account verification returned HTTP ${verified.status()}.`);
      await authRequest(context, origin, "sign-in", { email: identity.email, password: identity.password });
    } else {
      await seedProduct(app, await context.newPage(), pool, schema);
    }
    return await context.storageState();
  } finally {
    await context.close();
  }
}

async function captureTodo(page, shot, mobile) {
  await visit(page, "/tasks", page.getByText(todoTasks[0], { exact: true }));
  for (const title of todoTasks.slice(1)) await page.getByText(title, { exact: true }).waitFor();
  await shot("list");
  if (mobile) {
    await button(page, "Toggle sidebar").click();
    await shot("mobile-sidebar", button(page, "Settings"));
  }
  await button(page, "Settings").click();
  const settings = page.getByRole("dialog", { name: "Settings" });
  await shot("settings", settings.getByText(identity.email, { exact: true }));
  await settings.getByRole("button", { name: "Close settings", exact: true }).click();
  await button(page, "List options").click();
  if (mobile) await button(page, "Theme & background").click();
  else await page.getByRole("menuitem", { name: "Theme & background" }).click();
  await shot("appearance", page.getByRole("button", { name: / wallpaper$/ }).first());
}

async function captureKanban(page, shot) {
  await visit(page, "/", page.getByText(kanbanCards[0], { exact: true }));
  await page.locator('[data-save-status="saved"]').filter({ visible: true }).waitFor();
  const openMenu = button(page, "Open menu");
  const mobile = await openMenu.isVisible();
  await shot("board");
  await button(page, "Board actions").click();
  const actions = page.getByRole(mobile ? "dialog" : "menu", { name: "Board actions", exact: true });
  await shot("board-menu", actions);
  await actions.getByRole(mobile ? "button" : "menuitem", { name: "Settings", exact: true }).click();
  await shot("settings", page.getByRole("dialog", { name: "Settings" }));
  if (mobile) {
    await button(page, "Close settings").click();
    await openMenu.click();
    await shot("mobile-sidebar", page.getByRole("dialog", { name: "OpenKanban" }).getByRole("navigation", { name: "Boards" }));
  }
}

async function captureOutline(page, shot, mobile) {
  await visit(page, "/", page.locator(".tiptap").getByText(noteBody, { exact: true }));
  await shot("note-editor");
  await button(page, "Note options").click();
  const menu = mobile ? page.getByRole("dialog", { name: "Note options" }) : page.getByRole("menu");
  await shot("header-actions", menu);
  await page.keyboard.press("Escape");
  if (mobile) {
    await button(page, "Open OpenOutline navigation").click();
    await shot("mobile-sidebar", button(page, "Settings"));
  }
  await button(page, "Settings").click();
  await shot("settings", page.getByRole("dialog", { name: "Settings" }));
}

async function captureViewport(browser, options, render) {
  for (let attempt = 0; ; attempt++) {
    const context = await browser.newContext(options);
    try {
      await blockHotReload(context);
      await render(context);
      return;
    } catch (error) {
      // Next dev can reload the tab while it finishes compiling a route.
      if (attempt || stop.signal.aborted || !/context was destroyed|frame was detached/i.test(error.message)) {
        throw error;
      }
    } finally {
      await context.close();
    }
  }
}

async function captureApp(browser, app, origin, server, pool, schema, out) {
  const directory = path.join(out, app);
  await mkdir(directory, { recursive: true });
  const account = app === "account";
  // Capture public pages first so a fixture failure still leaves the sign-in baseline.
  for (const signedIn of [false, true]) {
    const storageState = signedIn ? await signUp(browser, app, origin, server, pool, schema) : undefined;
    for (const mode of modes) {
      for (const width of widths) {
        stop.signal.throwIfAborted();
        await captureViewport(browser, {
          baseURL: origin, colorScheme: mode, reducedMotion: "reduce",
          viewport: { width, height: 900 }, deviceScaleFactor: 1,
          locale: "en-US", timezoneId: "UTC", serviceWorkers: "block", storageState,
        }, async (context) => {
          const page = await context.newPage();
          page.setDefaultTimeout(30_000);
          await page.clock.setFixedTime(testDate);
          const shot = async (screen, ready) => {
            if (ready) await ready.waitFor();
            await page.mouse.move(0, 0);
            await page.evaluate(async () => {
              const backgrounds = Array.from(document.querySelectorAll('[style*="background-image"]'))
                .flatMap((element) => [...getComputedStyle(element).backgroundImage.matchAll(/url\("([^"]+)"\)/g)]
                  .map((match) => match[1]));
              const images = backgrounds.map((source) => {
                const image = new Image();
                image.src = source;
                return image;
              });
              await Promise.all([
                document.fonts.ready,
                ...[...document.images, ...images].map((image) => {
                  image.loading = "eager";
                  return image.decode().catch(() => {});
                }),
              ]);
              await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
            });
            const filename = `${screen}-${mode}-${width}.png`;
            await page.screenshot({ path: path.join(directory, filename), animations: "disabled", caret: "initial" });
            console.log(`${app}/${filename}`);
          };

          if (!signedIn) {
            await visit(page, "/login", heading(page, "Sign in"));
            await shot("sign-in");
            if (account) {
              await visit(page, "/signup", heading(page, "Create account"));
              await shot("sign-up");
              await visit(page, "/forgot-password", heading(page, "Forgot password?"));
              await shot("forgot-password");
            }
          } else if (account) {
            await visit(page, "/apps", button(page, "Sign out"));
            await shot("apps");
            await visit(page, "/settings", heading(page, "Account settings"));
            await shot("settings");
            await visit(page, "/connected-ai?tab=services", heading(page, "No AI apps connected yet"));
            await shot("ai-connections");
          } else {
            const capture = { todo: captureTodo, kanban: captureKanban, outline: captureOutline }[app];
            await capture(page, shot, width === 390);
          }
        });
      }
    }
  }
}

async function captureAll(out) {
  await mkdir(out, { recursive: true });
  if ((await pngFiles(out)).size) throw new Error(`Choose an output directory without PNG files: ${out}`);
  const browser = await chromium.launch();
  const failures = [];
  try {
    for (const app of apps) {
      stop.signal.throwIfAborted();
      try {
        await withApp(app, (origin, server, pool, schema) => captureApp(browser, app, origin, server, pool, schema, out));
      } catch (error) {
        console.error(`${app}: ${error.message}`);
        failures.push(app);
      }
    }
  } finally {
    await browser.close();
  }
  console.log(`${(await pngFiles(out)).size} screenshots written to ${out}.`);
  if (failures.length) throw new Error(`Incomplete capture for ${failures.join(", ")}.`);
}

async function main(args) {
  if (args.length === 1 && args[0] === "--help") {
    console.log("Usage: npm run ui:screenshots -- [--out <dir> | --compare <dirA> <dirB>]");
  } else if (args[0] === "--compare" && args.length === 3) {
    await compare(path.resolve(args[1]), path.resolve(args[2]));
  } else if (!args.length || (args[0] === "--out" && args.length === 2)) {
    const out = args[1] ?? path.join(root, ".ui-screenshots",
      execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim());
    await captureAll(path.resolve(out));
  } else {
    throw new Error("Usage: npm run ui:screenshots -- [--out <dir> | --compare <dirA> <dirB>]");
  }
}

try {
  await main(process.argv.slice(2));
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
