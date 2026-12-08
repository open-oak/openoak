import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const app = readFileSync(new URL("../components/kanban-app.tsx", import.meta.url), "utf8");
const background = readFileSync(
  new URL("../components/kanban/board-background.tsx", import.meta.url),
  "utf8",
);

test("board changes reuse the shared wallpaper layers without remounting", () => {
  assert.match(app, /<BoardBackground/);
  assert.doesNotMatch(app, /key=\{activeBoard\.wallpaper\}/);
  assert.match(background, /<WallpaperLayers/);
  assert.match(background, /wallpaperBlur \? option\?\.blurred : option\?\.image/);
});

test("board theme and wallpaper controls dispatch independent patches", () => {
  assert.match(app, /onThemeChange=\{\(theme\) => dispatch\(\{ type: "updateBoardAppearance", updates: \{ theme \} \}\)\}/);
  assert.match(app, /onWallpaperChange=\{\(wallpaper\) => dispatch\(\{ type: "updateBoardAppearance", updates: \{ wallpaper \} \}\)\}/);
});
