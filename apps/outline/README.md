# OpenOutline

Maintained in the [OpenOak monorepo](https://github.com/open-oak/openoak/tree/main/apps/outline).
The earlier separate repository is a historical archive.

The canonical hosted app is `https://outline.openoak.org`. The branded entry
domain `https://app.openoutline.org` permanently redirects to the canonical
host while preserving the requested path and query string.

OpenOutline is the notes app in the OpenOak ecosystem, deployed at
`outline.openoak.org`. Independent installations use local accounts. Shared Account authentication is optional. Notes, flat folders, ordering, note colours, and
appearance settings live in this app's own database, keyed by the central
user ID.

User-created items remain notes; OpenOutline is the product name everywhere.

## Stack

Next.js 16, React 19, TypeScript, Tailwind CSS 4, Prisma 7 on PostgreSQL,
Better Auth. Package manager: **npm** (`package-lock.json`).

## Setup and checks

Use Node.js 22.x (22.18.0 or later), npm, and PostgreSQL 17. Keep the complete monorepo
checkout and its root npm lockfile. Follow [Self-hosting](../../docs/SELF_HOSTING.md)
for environment variables, local accounts, migrations, build and startup.

From the repository root, after setup:

```sh
npm run dev:outline
npm test --workspace=@openoak/outline
npm run typecheck --workspace=@openoak/outline
npm run lint --workspace=@openoak/outline -- --max-warnings=0
```

The save-safety and offline draft integration tests need a production build,
Playwright Chromium, and a disposable database in `OUTLINE_TEST_DATABASE_URL`.

```sh
npm run test:save-safety --workspace=@openoak/outline
npm run test:offline-drafts --workspace=@openoak/outline
```

## Project layout

- `app/` — page, server actions, styles
- `components/notes-app.tsx` — state, saving, and layout
- `components/notes/` — sidebar, editor, settings menu, background, dialogs
- `lib/notes-view.ts` — ordering, search, excerpts, and server-response merging
- `lib/note-save-queue.ts` — per-note debounced autosave scheduling
- `lib/notes-data.ts` — session-scoped data loading and validation
- `lib/folder-validation.ts` — normalized, case-insensitive folder naming
- `tests/` — `node --test` coverage of the two `lib` modules above

## Saving

Edits autosave on a short delay. Each note sends one save at a time.
Later edits wait and merge into the next request. The app tries to send pending
edits when you hide or close the tab.

OpenOutline stores pending edits to existing notes in IndexedDB as you type.
Once the server confirms a save, the app removes the edits it saved. A network
failure leaves the draft on this device. When the browser reconnects, the
editor retries pending saves. You can also choose **Try again** after a failed
save. If local draft storage is unavailable, the editor shows a notice and
holds unsaved edits in memory.

You can edit an open note when you lose the connection. If you reload or
close the editor while offline, reconnect and open the note again to recover
the draft. Opening a note requires a connection and a valid session. If the
server version changed, choose **Load latest** to discard the local draft,
**Keep my version** to save it against the latest known revision, or **Copy my
text** to copy it. Moving a note to Trash also checks the revision before
saving its recovery snapshot. Creating a note requires a connection.

The body can contain up to 80,000 characters, including Markdown formatting.
If the body exceeds the limit, shorten your draft and choose **Try again**.

Drafts belong to the account that made them. Signing out leaves those drafts
on this device and hides them from other accounts. When someone next signs in
and opens OpenOutline on this device, the app checks which stored draft
accounts were deleted and removes their drafts. Clearing this site's browser
data also removes drafts.

Note order is sent as a complete list of IDs. The server rejects a partial list
because renumbering part of a collection can give two notes the same position.

## Large collections

The initial request returns one 40-note metadata page and only the selected
note's body. Previous/next controls keep the DOM bounded, off-screen rows use
browser content visibility, and selecting a note fetches its body on demand.
Search runs on PostgreSQL and returns the same bounded page contract instead of
filtering an unbounded browser snapshot.

Manual reordering is available while the complete collection fits on one page.
Larger collections keep their stored order without renumbering unseen notes.


## Interaction notes

- Reorder notes by dragging (a line shows where the note will land), with the
  arrow buttons on each row, or with `Alt`+`Up`/`Down` while a note is focused.
- Search: `Escape` clears it; results show a count; the empty state differs for
  "no notes yet" and "no matches".
- Dialogs close on `Escape`, keep focus inside while open, and return focus to
  whatever opened them.
- Each note has its own colour, set in the editor footer and shown in the
  sidebar.

## License

AGPL-3.0-or-later.

See [Contributing](../../CONTRIBUTING.md) and
[Database architecture](../../docs/DATABASE.md).

## Markdown and OPML

Open **Note options** to download the current note as Markdown or OPML.
Markdown includes the note title as a level-one heading. OPML keeps list
nesting and uses `_complete` for checklist state.

In **Settings**, choose **Import Markdown**. Select a folder and up to 20
UTF-8 `.md` files, each up to 80 KB. Preview the title, checklist count, and
size before confirming. The first level-one heading supplies the title when
it starts the document. Otherwise the file name supplies the title. Import
converts content to the editor's supported Markdown. Note colors and folder
information are outside the file format. Repeat imports are marked as
duplicates. Choose **Import as copy** to keep an independent copy.
