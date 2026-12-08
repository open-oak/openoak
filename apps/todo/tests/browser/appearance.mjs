import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { chromium } from "playwright";

// Run against a standalone Todo instance with a disposable database.
const baseURL = process.env.TODO_BROWSER_URL ?? "http://127.0.0.1:3871";
const output = process.env.TODO_SCREENSHOT_DIR ?? "/tmp/openoak-appearance";
const email = `appearance-${randomUUID()}@example.test`;
const browser = await chromium.launch();
await mkdir(output, { recursive: true });

async function openPicker(page, mobile) {
  const trigger = page.getByRole("button", { name: "List options" });
  // The desktop header may move its menu into the title grid just after hydration.
  try {
    await trigger.click({ timeout: 1_500 });
  } catch (error) {
    if (error.name !== "TimeoutError") throw error;
    await trigger.click({ timeout: 5_000 });
  }
  if (mobile) await page.getByRole("button", { name: "Theme", exact: true }).click();
  else await page.getByRole("menuitem", { name: "Theme & background" }).click();
}

async function waitForWallpaper(page, expected) {
  await page.waitForFunction((present) => (
    Boolean(document.querySelector("[data-list-wallpaper]")) === present &&
    Boolean(document.querySelector('div[style*="/1.webp"]')) === present
  ), expected);
}

async function waitForTheme(page, theme) {
  await page.waitForFunction((value) => document.documentElement.dataset.currentTheme === value, theme);
}

async function readContrast(page) {
  return page.getByRole("heading", { level: 1 }).evaluate((title) => {
    const ctx = document.createElement("canvas").getContext("2d");
    function luminance(color) {
      ctx.fillStyle = color;
      ctx.fillRect(0, 0, 1, 1);
      const [r, g, b, alpha] = ctx.getImageData(0, 0, 1, 1).data;
      if (alpha !== 255) throw new Error(`Expected an opaque color: ${color}`);
      const [red, green, blue] = [r, g, b].map((component) => {
        const channel = component / 255;
        return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
      });
      return red * 0.2126 + green * 0.7152 + blue * 0.0722;
    }
    const ratio = (a, b) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    const styles = getComputedStyle(title);
    const accent = luminance(styles.color);
    return {
      title: ratio(accent, luminance(styles.backgroundColor)),
      hoverIndicator: ratio(accent, luminance(styles.getPropertyValue("--muted"))),
    };
  });
}

try {
  const signup = await browser.newContext({ baseURL });
  const seed = await signup.newPage();
  await seed.goto("/");
  await seed.getByRole("button", { name: "Need an account? Sign up" }).click();
  await seed.getByLabel("Name", { exact: true }).fill("Appearance test");
  await seed.getByLabel("Email", { exact: true }).fill(email);
  await seed.getByLabel("Password", { exact: true }).fill(randomUUID());
  await seed.getByRole("button", { name: "Create account" }).click();
  await seed.getByRole("heading", { name: "My Day" }).waitFor();
  await seed.getByPlaceholder("Add a task").fill("Test the wallpaper");
  await seed.getByPlaceholder("Add a task").press("Enter");
  await seed.getByRole("button", { name: "Open Test the wallpaper" }).waitFor();
  await seed.getByRole("button", { name: "Mark as important" }).click();
  await seed.getByRole("status").filter({ hasText: "Saved" }).first().waitFor();
  await seed.getByRole("button", { name: "New list" }).click();
  await seed.getByPlaceholder("List name").fill("Appearance test list");
  await seed.getByRole("button", { name: "Create list" }).click();
  await seed.waitForURL("**/lists/*");
  const listPath = new URL(seed.url()).pathname;
  const storageState = await signup.storageState();
  await signup.close();

  for (const mode of ["light", "dark"]) {
    for (const mobile of [false, true]) {
      const viewport = mobile ? { width: 390, height: 844 } : { width: 1440, height: 900 };
      const device = mobile ? "mobile" : "desktop";
      const context = await browser.newContext({ baseURL, storageState, viewport, colorScheme: mode, hasTouch: mobile });
      const page = await context.newPage();

      for (const path of ["/", listPath]) {
        console.log(`Checking ${mode} ${device} ${path === "/" ? "My Day" : "custom list"}`);
        await page.goto(path);
        await page.waitForFunction((mode) => document.documentElement.classList.contains(mode), mode);
        await openPicker(page, mobile);
        await page.getByRole("button", { name: "None", exact: true }).click();
        await waitForWallpaper(page, false);
        await page.getByRole("button", { name: "Default", exact: true }).click();
        await waitForTheme(page, undefined);
        await page.getByRole("button", { name: "Wallpaper 1", exact: true }).click();
        await waitForWallpaper(page, true);
        await page.getByRole("button", { name: "Purple", exact: true }).click();
        await waitForTheme(page, "purple");
        for (const name of ["Purple", "Wallpaper 1"]) {
          assert.equal(await page.getByRole("button", { name, exact: true }).getAttribute("aria-pressed"), "true");
        }

        await page.reload();
        await waitForWallpaper(page, true);
        await waitForTheme(page, "purple");

        if (path === "/") {
          await page.getByRole("button", { name: "Remove importance" }).waitFor();
          await page.screenshot({ path: join(output, `${mode}-${device}.png`) });
        }
      }

      if (!mobile) {
        await openPicker(page, false);
        for (const theme of ["Default", "Blue", "Purple", "Coral", "Green", "Gold"]) {
          await page.getByRole("button", { name: theme, exact: true }).click();
          await waitForTheme(page, theme === "Default" ? undefined : theme.toLowerCase());
          const { title, hoverIndicator } = await readContrast(page);
          assert.ok(title >= 4.5, `${mode} ${theme} title contrast: ${title}`);
          assert.ok(hoverIndicator >= 3, `${mode} ${theme} indicator contrast: ${hoverIndicator}`);
          console.log(`${mode} ${theme}: title ${title.toFixed(2)}, indicator on hover ${hoverIndicator.toFixed(2)}`);
        }
      }

      await context.close();
      console.log(`${mode} ${device}: My Day and custom-list appearance persisted after reload`);
    }
  }
} finally {
  await browser.close();
}
