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

Reorder notes on any page. Each move sets a rank next to one other note.
If the gap between ranks runs out, OpenOutline spreads the ranks out again
in one transaction. New and restored notes go at the end of the global order.


## Interaction notes

- Press Enter in the title to move to the start of the note body.
- Press Ctrl/Cmd+K to add or edit a link. Clear the URL to remove the link.
- Open **Note options** to copy or delete a note, see its details, or find keyboard shortcuts.
- On phones, use **More** in the formatting bar for lists, indentation, undo, and redo.
- The mobile navigation sheet keeps focus inside. Escape or Close returns focus to the navigation button. Creating a note moves focus to its title.
- Press Ctrl/Cmd+Alt+N to create a note or Ctrl/Cmd+Alt+F to search notes. Escape clears a search in the sidebar.
- The editor shows **Loading note** while it opens a note.
- Select Open note or press `Ctrl+P` (`Cmd+P` on Mac) to find a note by title.
  The empty field lists notes you opened on this device, followed by recently
  updated notes. Use the arrow keys to select a result and press Enter to open it.
- Search notes by title or body. Results highlight the first visible body
  match when available. Press Escape in the search field to clear it.
- Drag a note onto another note on the same page. A line shows where it will
  land. Use **Move up**, **Move down**, or `Alt`+`Up`/`Down` on a focused
  note to move it one position, including onto the previous or next page.
- Reorder in All notes, Unsorted notes, or a folder. On a touch screen, hold a note before dragging it. A folder move places the
  note next to its visible neighbour in the global order. Clear search to
  reorder, and wait for a new note to appear in the sidebar before moving it.
- Search: `Escape` clears it; results show a count; the empty state differs for
  "no notes yet" and "no matches".
- Dialogs close on `Escape`, keep focus inside while open, and return focus to
  whatever opened them.
- In **Note options**, choose **Theme & background** to set the appearance
  for all notes. Choose the theme and wallpaper independently. **None**
  removes the wallpaper and keeps your theme, blur, and transparency settings.

## License

AGPL-3.0-or-later.

See [Contributing](../../CONTRIBUTING.md) and
[Database architecture](../../docs/DATABASE.md).

## Markdown and OPML

Open **Note options** to download the current note as Markdown or OPML.
Markdown includes the note title as a level-one heading. OPML keeps list
nesting and uses `_complete` for checklist state.

In **Settings**, choose **Import Markdown**. Select a folder and up to 20
UTF-8 `.md` files. Each converted note body can contain up to 80,000 UTF-16
code units, the same limit as a saved note. The request can contain up to
4 MiB including JSON encoding. Preview the title, checklist count, file size,
and warnings before confirming. The first level-one heading supplies the
title when it starts the document. Otherwise the file name supplies the
title. Import converts content to the editor's supported Markdown. Note
colors and folder information are outside the file format. Repeat imports
are marked as duplicates. Choose **Import as copy** to keep an independent
copy.

Tables and raw HTML blocks become code blocks that show the source. Markdown
images become links with the image description as the label. If the editor
cannot link to the image URL, it keeps the URL as text. A YAML front matter
block at the start of the file is removed. Preview warns about these changes
and about files that produce an empty note body.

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

## Note links

Type `[[` in the note body, or choose **Link to a note** from the **Link**
menu. Search by title and select a note. Use the arrow keys and Enter,
or tap a result. The link text uses the title at the time you insert it.
Renaming the target keeps the link working.

Use Ctrl+click (Cmd+click on macOS) or select **Open note** in the **Link**
menu to open the linked note in a new tab. **Linked from** shows up to 20
of your active notes that link to the current note, ordered by most
recently updated. It shows a title and a short preview of each source.
Moving a source to Trash removes it from this list. Restoring it adds it
back if it still links here.

Links use Markdown URLs like `/?note=NOTE_ID`. Markdown downloads keep
these URLs. JSON exports keep the note IDs and the body links. Outline
currently offers JSON export only. A restore that preserves IDs keeps
links working. If an import assigns new IDs, the links still point to
the old IDs.

### Index existing notes

Apply the `20261208225000_note_links` migration before running the new
Outline and MCP versions. It creates the backlink table and a unique
index on the source note's owner and ID. Schedule the migration for a
period of low write activity on large installations.

Backlinks are derived from Markdown each time a note is saved or
restored. For absolute links, set `OUTLINE_PUBLIC_URL` to the same
public Outline URL in both Outline and MCP. It defaults to
`https://outline.openoak.org`.

To index all existing active notes at once, run this command from the
repository root with the Outline database URL and schema in the
environment. The script reads 100 IDs at a time and locks one source
note per transaction. It can run while the app accepts edits. It is
safe to rerun. To resume, pass the last printed note ID as an argument.

```sh
node --import tsx apps/outline/scripts/backfill-note-links.ts
```

A code rollback can leave the additive migration in place. If the
older version accepts writes, rerun the backfill after upgrading again.


To check the index and the editor on a disposable database, set
`OUTLINE_TEST_DATABASE_URL` and run the following commands. The browser
test uses a production build and Playwright Chromium.

```sh
npm run test:note-link-index --workspace=@openoak/outline
npm run test:note-link-picker --workspace=@openoak/outline
```

## Heading sections

Use the minus or plus button beside a heading to fold or unfold its section.
A section ends at the next heading of the same or higher level. Use
`Ctrl/Cmd+.` at the caret to toggle a section. **Note options** has
**Collapse all** and **Expand all**.

The browser remembers folds for each note on this device. Moving the caret into
folded text or searching for matching text in the notes sidebar reveals that
text. `Ctrl/Cmd+F` expands sections before opening the browser's Find bar.
Saving, copying a note, and exporting use its full content.

## Restore a JSON backup

In **Settings**, choose **Restore from backup** and select an OpenOutline
version 1 JSON export up to 32 MiB. Select **Preview restore** to see what the
backup adds and which items are already present. Select **Confirm restore** to
apply the changes. Select **Also restore appearance** to use the backup's
appearance settings.

Matching folder names merge. Existing notes with the same ID are kept, including
notes already in Trash. A restore to a different account assigns new IDs to
added notes. A same-account restore keeps available note IDs. If a folder is
missing from the backup, its notes are restored as unfiled. Active notes are
appended to the existing notes. Deleted notes return to Trash. A retry of the
same confirmation returns the result of the original restore.
