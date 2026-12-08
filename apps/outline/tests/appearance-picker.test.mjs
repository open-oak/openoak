import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const picker = readFileSync(new URL("../components/notes/appearance-picker.tsx", import.meta.url), "utf8");
const notesApp = readFileSync(new URL("../components/notes-app.tsx", import.meta.url), "utf8");
const actions = readFileSync(new URL("../app/actions.ts", import.meta.url), "utf8");

test("theme and wallpaper controls patch only their own settings", () => {
  assert.match(picker, /onClick=\{\(\) => onPatch\(\{ accentColor: color\.value \}\)\}/);
  assert.match(picker, /onClick=\{\(\) => onPatch\(\{ wallpaper: wallpaper\.id \}\)\}/);
  assert.match(picker, /const active = settings\.accentColor === color\.value/);
});

test("None clears the wallpaper and preserves other settings", () => {
  assert.match(picker, /aria-pressed=\{!hasWallpaper\}\s+onClick=\{\(\) => onPatch\(\{ wallpaper: "none" \}\)\}\s*>\s*None\s*</);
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
