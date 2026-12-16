import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const app = readFileSync(new URL("../components/notes-app.tsx", import.meta.url), "utf8");
const editor = readFileSync(new URL("../components/notes/editor.tsx", import.meta.url), "utf8");
const actionsMenu = readFileSync(new URL("../components/notes/header-actions-menu.tsx", import.meta.url), "utf8");

test("the note menu sits in the editor header beside the save status", () => {
  assert.match(editor, /<SaveStatus state=\{displaySaveState\} variant="compact" \/>\s*<HeaderActionsMenu note=\{note\}/);
  assert.doesNotMatch(app, /floatingActionsRef|desktopActionsInside/);
});

test("the note menu holds note actions only", () => {
  assert.doesNotMatch(actionsMenu, /Theme|Keyboard shortcuts|Collapse all/);
  assert.match(actionsMenu, /label: "Move to",\s*groups:/);
  assert.match(actionsMenu, /label: "Download",\s*groups:/);
});

test("Outline remembers the trigger before every menu, dialog, and mobile overlay", () => {
  assert.match(app, /overlayReturnFocusRef\.current = document\.activeElement/);
  assert.match(app, /onOpenSidebar=\{\(event\) => \{\s*overlayReturnFocusRef\.current = event\.currentTarget/);
  assert.match(app, /onOpenSettings=\{\(\) => \{ rememberOverlayTrigger\(\)/);
  assert.match(app, /onDelete: \(note: NoteItem\) => \{[^]*?\[aria-label="Note options"\][^]*?overlayReturnFocusRef\.current = options\.find[^]*?setDeleteTarget\(note\)/);
});

test("Outline restores focus for every close path with a mobile-navigation fallback", () => {
  assert.match(app, /if \(target\?\.isConnected\) target\.focus\(\)/);
  assert.match(app, /\[aria-label="Open OpenOutline navigation"\]/);
  assert.match(app, /onClose=\{\(\) => setSettingsOpen\(false\)\}\s+returnFocus=\{restoreOverlayTrigger\}/);
  assert.match(app, /onCancel=\{\(\) => \{ setDeleteTarget\(null\); restoreOverlayTrigger\(\); \}\}/);
  assert.match(app, /onConfirm=\{async \(\) => \{ await handleDelete\(deleteTarget\); restoreOverlayTrigger\(\); \}\}/);
});
