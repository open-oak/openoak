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

Edits autosave after a short pause. Each note sends one save at a time.
Later edits wait and merge into the next save. Hiding or closing the tab
flushes queued saves. A failed save keeps the draft in this tab. Choose
**Try again** to resend it.

If another tab or an MCP client saved first, the editor keeps your draft and
shows a conflict. **Load latest** replaces the draft with the saved note.
**Keep my version** saves your draft against the revision returned with the
conflict. **Copy my text** copies your draft to the clipboard. Moving a note
to Trash also checks the revision before saving its recovery snapshot.

The body can contain up to 80,000 characters, including Markdown formatting.
If the body exceeds the limit, shorten your draft and choose **Try again**.

Note order is sent as a complete list of IDs. The server rejects a partial
list, since renumbering part of a collection can give notes the same position.

The save-safety integration test uses a disposable PostgreSQL schema, a
production build, and Playwright Chromium. Set `OUTLINE_TEST_DATABASE_URL`,
then run `npm run test:save-safety --workspace=@openoak/outline`.

## AI connection edits

MCP clients can append Markdown, add Markdown at the end of a heading
section, and change one checklist item. These edits use the same revision
check as editor saves. See [Outline note writes](../mcp/README.md#outline-note-writes)
for the tool contract.

OpenOutline saves a receipt for each completed operation. The receipt records
the OAuth client, time, operation and revisions. It keeps the previous
stored body for the latest 10 body-changing MCP edits per note. The body
snapshot is cleared from older receipts as new edits commit. Receipt
metadata remains available for retries until the note or account is
permanently deleted. Moving a note to Trash preserves receipts and
snapshots. Code rollback can leave the additive receipt table in place.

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

## Review AI edits

Open **Note options**, then **AI edits**. Each receipt shows the connection,
time, tool, and change summary. OpenOutline shows the client ID when the
Account connection name is unavailable.

Choose **Undo** to restore the earlier text as a new revision. If the note
changed after the AI edit, select **Open earlier version as a copy**. This
creates a separate note in the same folder and leaves the original intact.

Undo can use earlier bodies from the last 10 recorded AI edits per note that
changed the text. Undo receipts do not use those slots. Permanent deletion removes the
receipts and earlier bodies. See the [MCP guide](../mcp/README.md#preview-and-undo-outline-edits)
for previews and agent access to receipts.

## Daily notes

Select **Today** in the sidebar to open the note for your current calendar
date. On mobile, open navigation to find Today. The web app passes your
browser's IANA time zone to the server. The first click creates the note in
**Daily notes**. You can rename or move the note and Today still finds it.

Use **Settings** to save an optional **Daily note template** of up to 10,000
characters of Markdown. It applies to future daily notes.

A daily note in **Deleted notes** holds its date. Restore it to open it again.
Permanent deletion frees the date so Today can create a new note.
