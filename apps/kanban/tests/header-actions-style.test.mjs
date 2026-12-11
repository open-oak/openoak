import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const primitives = readFileSync(new URL("../components/kanban/primitives.tsx", import.meta.url), "utf8");
const sharedButton = readFileSync(new URL("../../../shared/ui/button.tsx", import.meta.url), "utf8");
const sharedStatus = readFileSync(new URL("../../../shared/chrome/save-status.tsx", import.meta.url), "utf8");
const app = readFileSync(new URL("../components/kanban-app.tsx", import.meta.url), "utf8");
const workspace = readFileSync(new URL("../app/styles/workspace.css", import.meta.url), "utf8");

test("Kanban uses shared save status and a touch-sized board menu trigger", () => {
  assert.match(app, /<ActionsMenuTrigger asChild>\s+<Button[\s\S]*?size="icon-touch"[\s\S]*?aria-label="Board actions"/);
  assert.match(sharedButton, /"icon-touch": "[^"]*size-10[^"]*pointer-coarse:before:size-11/);
  assert.match(primitives, /<SaveStatus\s+state=\{saveStates\[status\]\}/);
  assert.match(sharedStatus, /<Icon[^>]+size-3\.5/);
  assert.match(app, /<SyncBadge status=\{sync\.status\} compact \/>/);
});

test("Kanban title stays centered and no taller than the header actions", () => {
  assert.match(workspace, /\.board-header \{[^}]*display: grid;[^}]*grid-template-columns: minmax\(8\.625rem, 1fr\) minmax\(0, auto\) minmax\(8\.625rem, 1fr\);/s);
  assert.match(workspace, /\.board-title \{[^}]*height: 2\.5rem;[^}]*justify-content: center;/s);
  assert.match(workspace, /\.board-title-row \{[^}]*grid-column: 2;[^}]*justify-self: center;/s);
  assert.match(workspace, /\.board-title-row h1 \{[^}]*text-align: center;/s);
  assert.match(workspace, /\.board-title-input \{[^}]*height: 2\.25rem;[^}]*font-size: 1rem;[^}]*text-align: center;/s);
  assert.match(workspace, /\.board-actions \{[^}]*grid-column: 3;[^}]*justify-self: end;/s);
  assert.match(app, /className=\{cn\("board-title board-title-editing"/);
});
