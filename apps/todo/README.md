# OpenTodo

Maintained in the [OpenOak monorepo](https://github.com/open-oak/openoak/tree/main/apps/todo).
The earlier separate repository is a historical archive.

The canonical hosted app is `https://todo.openoak.org`. The branded entry
domain `https://app.opentodo.org` permanently redirects to the canonical host
while preserving the requested path and query string.

OpenTodo is a self-hostable task app inspired by Microsoft To Do, minus the Microsoft account obstacle course. It is the task app in the OpenOak ecosystem, deployed at `todo.openoak.org`.

![Open Todo desktop view](docs/assets/open-todo-desktop.png)

It supports task capture, smart lists, custom lists, due dates, subtasks, notes, search, sorting, bulk actions, themes, and wallpapers. Independent installs use local accounts. Shared OpenOak authentication is optional.

## Features

- Smart lists: My Day, Important, Planned, and Tasks. Turn on All and Completed under Settings > Smart lists.
- Custom lists with drag ordering.
- Shareable custom lists with signed, revocable invite links and editor membership. Smart lists and the built-in Tasks list always stay private.
- Task details with notes, due dates, repeats, importance, My Day, and subtasks.
- Timed task reminders with opt-in Web Push. See [Reminders](../../docs/REMINDERS.md).
- Search, sorting, bulk complete, bulk move, copy, and delete.
- Import from Microsoft To Do (JSON or CSV from the open-source Microsoft To Do Export tool) or from pasted text. See [Importing tasks](#importing-tasks).
- Responsive desktop and mobile layouts.
- Themes, wallpapers, dark mode, and optional Transparent UI.
- Local accounts with Better Auth and optional shared OpenOak authentication.
- PostgreSQL persistence through Prisma.
- Page-aware collaboration sync every 15 seconds while the page is visible, with ETag/304 support and optimistic-edit protection.

## Stack

- Next.js 16, React 19, TypeScript
- Tailwind CSS 4
- Prisma 7 with PostgreSQL
- Better Auth
- Zustand
- Vitest
- Vercel-ready, not Vercel-only

## Setup

Use Node.js 22.x (22.18.0 or later), npm, and PostgreSQL 17. Keep the complete monorepo
checkout and install dependencies from its root with `npm ci`. Follow
[Self-hosting](../../docs/SELF_HOSTING.md) for the environment variables,
migrations, build and startup. Leave shared Account variables unset to use local
accounts.

## Sharing and privacy

- Only user-created `CUSTOM` lists can be shared. My Day, Important, Planned,
  and the built-in Tasks list are private per account and never accept members.
- Owners create, copy, rotate, or disable a list invite and can remove editors.
- Editors can edit tasks, rename the list, and change its theme/background.
  They cannot invite or remove people, delete the list, or transfer ownership.
- Opening an invite is read-only. A signed-in user joins only after pressing
  **Join list**, which submits an explicit POST-backed server action.
- Invite URLs contain only a compact random bearer token. They expose no list ID,
  account data, or authentication secret.
- OpenTodo polls only the visible task page. Local drafts and pending optimistic
  changes overlay incoming rows so polling does not interrupt typing.

## Repeating tasks

Set **Repeat** in the task details. OpenTodo uses the due date and your device’s
time zone. If you have not set a due date, the first occurrence is due today.
Monthly and yearly repeats use the last day of a short month and return to the
original day when it exists.

Complete the task to create the next occurrence with unchecked steps. Reopening
keeps the occurrence that OpenTodo already created. Use **Skip this occurrence**
to move an open task to its next due date, or **Stop repeating** to keep a single
task. Clearing the due date also stops repeats.

## Daily planning

My Day uses the calendar date in your device time zone. Open **From earlier**
to review unfinished tasks from past days. Add a task to today, dismiss it,
or choose **Plan for tomorrow** from its task options. You can preview tomorrow
in My Day. Planning keeps the original due date and is private in shared lists.

Suggestions show up to five tasks in each of four groups: overdue, due today,
due tomorrow, and added in the last seven calendar days. Planned groups tasks
by due date and starts the week on Monday. Completed shows the latest
completions first.

Apply the My Day migration before starting updated web or MCP processes. The
migration converts existing pins to the UTC calendar date at migration time.
If your local date differs that day, those pins appear under From earlier or
Tomorrow as appropriate. MCP's existing `isMyDay` field uses the time zone
from your most recent web session, with UTC as the default.

## Importing tasks

Settings > Import tasks, or open `/?import=microsoft-to-do` (the website links
here). Preview each list’s task, step, completion, due date, repeat, and skip
counts before confirming. OpenTodo shows the same counts after import.
`POST /api/import` accepts same-origin JSON up to 4 MB and writes only into
the signed-in user's own lists. Use `preview: true` to get counts without writes.

- **Microsoft To Do file:** the JSON (`--type json`) or generic CSV
  (`--type csv`) output of
  [Microsoft To Do Export](https://github.com/daylamtayari/Microsoft-To-Do-Export).
  A raw Microsoft Graph `{ "value": [...] }` list response also works.
  Lists, tasks, notes, steps, due dates, importance and completed state map
  directly. JSON also maps completion times and supported daily, weekly,
  absolute-monthly and absolute-yearly repeats. OpenTodo keeps relative repeats,
  ranges with an end, reminders, start dates and categories in task notes.
  Attachments and the Flagged email list are skipped and counted in the receipt.
- **Pasted text:** one task per line, indented lines are steps, `# Name`
  starts a list, `[x]` or a check mark marks a task done.
- The source default list goes into the built-in Tasks list; other lists match
  an owned list by name (case-insensitive) or are created. Due dates use noon
  on the due day, in the repeat’s time zone when present and UTC otherwise.
  Imported tasks keep their original creation time.
- A task that already exists in the target list with the same title (and the
  same creation time, when the source has one) is skipped, so running an
  import again is safe.
- The importer does not support Microsoft's own export format.

Parsers live in `lib/todo-import.ts` (pure, unit-tested); database writes in
`lib/todo-import-server.ts`.

## Your data

In **Settings > Export data**, download your owned lists as OpenTodo JSON.
To restore the file on another instance, open **Settings > Import tasks >
OpenTodo file**, then choose **Preview import** and **Confirm import**.
Tasks from the built-in Tasks list go into your Tasks list. Restored custom
lists belong to you. Invite collaborators again. A repeated restore skips
existing or trashed tasks by source ID and keeps your edits. Older OpenTodo
version 2 downloads also work. For a legacy completed task without a
completion date, restore uses the last update date.

`GET /api/export` returns `format: "opentodo"`, `version: 1`, `exportedAt` and
`lists`. Each list has a stable ID, name, kind, theme, wallpaper, order,
timestamps, a membership count in `membership.editorCount`, and its tasks.
Tasks include notes, steps in `subtasks`, due and completion timestamps,
recurrence and its advancement flag, order, and your own importance and My
Day state. An owned task also includes reminders you set. Timestamps use ISO 8601 UTC. `myDayDate` is a calendar date.
`sharedPersonalStates` records your flags on lists you joined for reference.
Restore copies owned lists and tasks. Invite links, membership records,
other users' private data, joined list content and Trash stay on the
source instance.

OpenTodo reads exports in database pages and limits each export or restore to
4 MiB of UTF-8 JSON, 500 lists, 20,000 tasks and 200 steps per task. If the
archive exceeds a limit, OpenTodo returns an error before offering a file.
For API restore, POST the JSON file as the request body to
`/api/import?format=opentodo&preview=true`. Use the same body with
`preview=false` to confirm.

From **List options**, choose **Export as Markdown** for a checklist with
indented steps, due dates and notes. **Export as CSV** puts each task and
step on its own row. **Print list** opens a print view with the full list and
hides the print button on paper. These actions follow list read access.

CSV columns are `type` (task or step), `id`, `parent_task_id`, `title`,
`completed`, `due_at`, `completed_at`, `important`, `my_day_date`, and
`notes`, `reminder_at`, and `reminder_time_zone`. A step has a parent task ID and leaves the task-only columns blank.
CSV prefixes text that could be interpreted as a spreadsheet formula with
an apostrophe. The list actions are for reading and printing. Use the
OpenTodo JSON file for restore.

## Deployment

Use this workspace from the monorepo for hosted or independent deployments.
[Self-hosting](../../docs/SELF_HOSTING.md),
[Database architecture](../../docs/DATABASE.md), and
[Release and recovery](../../docs/RELEASE.md) define the supported setup.

For the collaboration schema rollout and rollback sequence, use
[the collaboration migration guide](docs/TODO_COLLABORATION_MIGRATION.md).

## Scripts

```bash
npm run dev             # start local dev server
npm run build           # prisma generate + next build
npm run start           # start production server
npm run lint            # eslint
npm run test            # vitest
npm run migrate         # prisma migrate dev
npm run migrate:deploy  # prisma migrate deploy
npm run generate        # prisma generate
```

## Project Layout

```text
app/          Next.js routes, layouts, API routes, and server actions
components/   UI and task app components
hooks/        Client hooks
lib/          Auth, Prisma, utilities, shared types
prisma/       Schema and migrations
store/        Zustand store and selectors
tests/        Vitest tests
public/       Icons, wallpapers, service worker assets
docs/assets/  README screenshot
```

## Contributing

- Ecosystem-wide architecture, env contract, and conventions live in
  [Contributing](../../CONTRIBUTING.md) and [Database architecture](../../docs/DATABASE.md).
- Add tests for task sorting, auth boundaries, and data ownership changes.
- Do not skip ownership checks in server actions.
- Keep self-hosting viable.
- Run `npm test`, `npm run lint`, and `npm run typecheck` before opening a PR.

## License

Open Todo is licensed under the GNU Affero General Public License v3.0 or later. See [LICENSE](../../LICENSE).

You may use, study, modify, self-host, and redistribute the app under the terms of the AGPL. If you run a modified version as a network service, the AGPL requires you to make the corresponding source code available to users of that service.
