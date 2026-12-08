import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { getWallpaperImage, toStoredWallpaper, toWallpaperChoice } from "../lib/appearance-options.ts";

const picker = readFileSync(new URL("../components/notes/appearance-picker.tsx", import.meta.url), "utf8");
const notesApp = readFileSync(new URL("../components/notes-app.tsx", import.meta.url), "utf8");
const actions = readFileSync(new URL("../app/actions.ts", import.meta.url), "utf8");

test("Outline maps its stored wallpaper IDs to the shared choices and back", () => {
  for (let id = 1; id <= 10; id++) {
    const stored = `wp${id}`;
    assert.equal(toWallpaperChoice(stored), String(id));
    assert.equal(toStoredWallpaper(String(id)), stored);
    assert.equal(getWallpaperImage(stored, false), `/${id}.webp`);
    assert.equal(getWallpaperImage(stored, true), `/${id}-blur50.webp`);
  }
  assert.equal(toStoredWallpaper("none"), "none");
  assert.equal(toWallpaperChoice("none"), "none");
  assert.equal(getWallpaperImage("none", true), undefined);
});

test("theme and wallpaper controls patch only their own settings", () => {
  assert.match(picker, /onThemeChange=\{\(accentColor\) => onPatch\(\{ accentColor \}\)\}/);
  assert.match(picker, /onWallpaperChange=\{\(choice\) => onPatch\(\{ wallpaper: toStoredWallpaper\(choice\) \}\)\}/);
});

test("a combined appearance patch goes to one profile update", () => {
  const save = notesApp.split("const patchSettings = useCallback(")[1].split("\n  );")[0];
  const action = actions.split("export async function updateSettings(")[1].split("export async function")[0];

  assert.match(picker, /onPatch: \(patch: Partial<NotesSettings>\) => void/);
  assert.match(notesApp, /onPatch=\{patchSettings\}/);
  assert.deepEqual(save.match(/updateSettings\([^)]*\)/g), ["updateSettings(patch)"]);
  assert.match(action, /data\.accentColor = input\.accentColor/);
  assert.match(action, /data\.wallpaper = input\.wallpaper/);
  assert.equal(action.match(/prisma\.notesProfile\.update\(/g)?.length, 1);
  assert.match(action, /prisma\.notesProfile\.update\(\{\s*where: \{ id: profile\.id \},\s*data,/);
});
