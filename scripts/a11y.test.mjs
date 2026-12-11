import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { createRequire } from "node:module";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import AxeBuilder from "@axe-core/playwright";
import { chromium } from "playwright";

const root = fileURLToPath(new URL("../", import.meta.url));
const require = createRequire(import.meta.url);
const sites = {
  "websites/openoak": ["/", "/todo/", "/kanban/", "/outline/"],
  "websites/opentodo": ["/"],
  "websites/openkanbanboard": ["/"],
  "websites/openoutline": ["/"],
};
const appRoutes = {
  todo: { "/login": "Sign in" },
  kanban: { "/login": "Sign in" },
  outline: { "/login": "Sign in" },
  account: { "/login": "Sign in", "/signup": "Create account" },
};
const widths = [390, 1280];
const commonRules = ["color-contrast", "button-name", "link-name", "page-has-heading-one", "label"];
const siteRules = [...commonRules, "bypass", "label-content-name-mismatch", "heading-order"];
const contentTypes = new Map([
  [".css", "text/css; charset=utf-8"],
  [".html", "text/html; charset=utf-8"],
  [".js", "text/javascript; charset=utf-8"],
  [".json", "application/json; charset=utf-8"],
  [".svg", "image/svg+xml"],
  [".webp", "image/webp"],
  [".woff2", "font/woff2"],
]);

function serve(directory) {
  const siteRoot = path.resolve(root, directory);
  const server = http.createServer((request, response) => {
    const pathname = decodeURIComponent(new URL(request.url, "http://localhost").pathname);
    const requested = pathname.endsWith("/") ? `${pathname}index.html` : pathname;
    const file = path.resolve(siteRoot, `.${requested}`);
    if (!file.startsWith(`${siteRoot}${path.sep}`) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
      response.writeHead(404).end("Not found");
      return;
    }
    response.setHeader("Content-Type", contentTypes.get(path.extname(file)) || "application/octet-stream");
    fs.createReadStream(file).pipe(response);
  });
  return new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve(server)));
}

async function checkPage(page, url, rules, { heading, productSite = false } = {}) {
  if (productSite) {
    // Wallpaper 12 exposed sub-4.5:1 CTA contrast in both copies of the sites.
    await page.addInitScript(() => { Math.random = () => 0.85; });
  }
  const response = await page.goto(url, { waitUntil: "domcontentloaded" });
  assert.equal(response?.status(), 200, url);
  assert.equal(page.url(), url, "Expected the requested page without a redirect");
  if (heading) {
    await page.getByRole("heading", { name: heading, level: 1, exact: true }).waitFor();
    await page.getByLabel("Email", { exact: true }).waitFor();
  }
  if (productSite) {
    await page.waitForFunction(() => document.documentElement.style.getPropertyValue("--cta") !== "");
  }
  await page.evaluate(() => document.fonts.ready);
  const axe = new AxeBuilder({ page }).withRules(rules);
  if (!heading && !productSite) {
    // The homepage marquee repeats decorative words. The real Privacy and
    // Terms links are outside this aria-hidden backdrop and remain in scope.
    axe.exclude(".footer-wordmark[aria-hidden='true']");
  }
  const { violations } = await axe.analyze();
  assert.deepEqual(violations.map(({ id, nodes }) => ({
    rule: id,
    elements: nodes.map(({ target, failureSummary }) => ({ target, failureSummary })),
  })), []);
}

async function withSignedOutApp(app, port, check) {
  const production = process.env.OPENOAK_A11Y_PRODUCTION === "1";
  const origin = `http://localhost:${port}`;
  // Signed-out routes have no session to look up. A dummy URL lets the
  // clients initialize without giving this test access to a database.
  const database = "postgresql://unused:unused@127.0.0.1:1/openoak_a11y";
  const child = spawn(process.execPath, [
    require.resolve("next/dist/bin/next"), production ? "start" : "dev",
    "--hostname", "127.0.0.1", "--port", String(port),
  ], {
    cwd: path.join(root, "apps", app),
    env: {
      ...process.env,
      NODE_ENV: production ? "production" : "development",
      NEXT_TELEMETRY_DISABLED: "1",
      BETTER_AUTH_URL: origin,
      BETTER_AUTH_SECRET: randomUUID(),
      AUTH_COOKIE_DOMAIN: "",
      DATABASE_URL: database,
      TODO_DATABASE_URL: database,
      KANBAN_DATABASE_URL: database,
      OUTLINE_DATABASE_URL: database,
      ACCOUNT_DATABASE_URL: app === "account" ? database : "",
      NEXT_PUBLIC_ACCOUNT_URL: "",
      EMAIL_TRANSPORT: "log",
      BOTID_ENABLED: "false",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  const done = once(child, "close");
  done.catch(() => {});
  let logs = "";
  const ready = AbortSignal.timeout(90_000);
  const started = new Promise((resolve) => {
    child.stdout.on("data", (chunk) => {
      logs += chunk;
      if (logs.includes("Ready in")) resolve();
    });
  });
  child.stderr.on("data", (chunk) => { logs += chunk; });
  try {
    await Promise.race([
      started,
      done.then(([code]) => { throw new Error(`Next.js exited with ${code}`); }),
      once(ready, "abort").then(() => { throw ready.reason; }),
    ]);
    await check(origin, production);
  } catch (error) {
    throw new Error(`${app} failed to complete accessibility checks.\n${logs}`, { cause: error });
  } finally {
    child.kill("SIGTERM");
    const force = setTimeout(() => child.kill("SIGKILL"), 4000);
    try {
      await done;
    } finally {
      clearTimeout(force);
    }
  }
}

async function withPage(browser, width, check) {
  const context = await browser.newContext({ viewport: { width, height: 900 }, reducedMotion: "reduce" });
  try {
    await check(await context.newPage());
  } finally {
    await context.close();
  }
}

test("landing pages pass focused accessibility checks", async (t) => {
  const browser = await chromium.launch({ headless: true });
  try {
    for (const [site, routes] of Object.entries(sites)) {
      const server = await serve(site);
      try {
        for (const route of routes) {
          for (const width of widths) {
            await t.test(`${site}${route} at ${width}px`, () => withPage(browser, width, (page) =>
              checkPage(page, `http://127.0.0.1:${server.address().port}${route}`, siteRules, { productSite: site !== "websites/openoak" || route !== "/" })));
          }
        }
      } finally {
        await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
      }
    }
  } finally {
    await browser.close();
  }
});

test("signed-out app pages pass focused accessibility checks", async (t) => {
  const browser = await chromium.launch({ headless: true });
  try {
    for (const [index, [app, routes]] of Object.entries(appRoutes).entries()) {
      await t.test(app, (appTest) => withSignedOutApp(app, 3960 + index, async (origin, production) => {
        for (const [route, heading] of Object.entries(routes)) {
          for (const width of widths) {
            await appTest.test(`${route} at ${width}px`, () => withPage(browser, width, async (page) => {
              await checkPage(page, origin + route, commonRules, { heading });
              if (production) {
                assert.equal(await page.locator("nextjs-portal").count(), 0, "No development indicator in production");
                assert.equal(await page.locator(".pwa-notice").count(), 0, "No PWA notice in a clean browser context");
              }
            }));
          }
        }
      }));
    }
  } finally {
    await browser.close();
  }
});
