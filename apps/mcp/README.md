# OpenOak MCP

OpenOak exposes one stateless Streamable HTTP MCP resource:

```text
https://mcp.openoak.org
```

Use that exact URL in MCP clients. There is intentionally no `/mcp` alias. Health checks use `/health`, and OAuth protected-resource discovery uses `/.well-known/oauth-protected-resource`.

The service requires OAuth authorization code + PKCE. Request `openoak:read` for read/search tools and `openoak:write` for mutations. Existing-record mutations must use the `updatedAt` or product `revision` returned by the latest read; conflicts are returned without overwriting newer data.

See [Self-hosting](../../docs/SELF_HOSTING.md#mcp) for the browser suite
and the current scope of self-host support.

## Outline note writes

Use the [OpenOutline agent recipes](docs/outline-recipes.md) to find, read, and update notes.

Read a note with `outline_get_note`. Pass its `revision` to
`outline_update_note` or `outline_delete_note`. Clients can still pass
`expectedUpdatedAt`. If a client passes both values, both must match.
Create, update and successful Trash results return a revision.

A stale update or Trash request returns a conflict with the current revision, title, body and
timestamp in `error.details.current`. Read the latest note and reconcile the
changes before retrying. Bodies above 80,000 characters return a validation
error.

### Small note edits

1. Call `outline_read_note_blocks` for the note's `revision`, heading paths,
   and checklist references. Use `nextCursor` for the next page. If the note
   changes during pagination, start again without a cursor. Each page has
   at most 50 blocks and a 1 MiB response limit.
2. With `openoak:write`, pass the note ID, revision and a fresh `operationId`
   to one of these tools:
   - `outline_append_to_note` with `markdown`. You can also get the revision
     from `outline_get_note`.
   - `outline_insert_under_heading` with `heading` and `markdown`. Use the
     exact heading text or copy its full `headingPath` array. The insert goes
     after any subsections, before the next heading of the same or higher
     level. If a match is missing or ambiguous, the error returns up to 20
     candidate paths.
   - `outline_set_checklist_item` with the task's `ref` and a Boolean
     `checked`. Setting an item to its current state returns `no_op` and
     keeps the same revision.
3. On `conflict`, read the latest note or blocks. Confirm the target again,
   then submit a new operation with the new revision. For a lost response,
   retry the exact input with the same operation ID. The server returns the
   original receipt with `status: "duplicate"`. A different input with the
   same ID returns `operation_id_reused`.

For example, after reading revision 7 of note `note-id`, call
`outline_insert_under_heading` with:

```json
{
  "id": "note-id",
  "revision": 7,
  "operationId": "meeting-2026-12-08-decisions",
  "heading": ["Weekly meeting", "Decisions"],
  "markdown": "- Send the revised draft on Friday."
}
```

Receipts include the previous and resulting revisions, receipt ID, verified
OAuth client ID, edit time and a short summary. Operation IDs are scoped to
the account and OAuth client. The optional `operationId` on
`outline_create_note` gives creates the same retry behavior. Replay requires
a currently accessible note. Permanent note or account deletion removes the
receipt and ends its replay guarantee.

Set `OUTLINE_TEST_DATABASE_URL` to a disposable database and run
`npm run test:outline --workspace=@openoak/mcp` to test the tools locally.

## Outline backlinks

The `outline_get_note` response includes `backlinks`, an array of up to
20 objects with `id` and `title`. Each object refers to an active note
owned by the caller that links to this note. Results are ordered by the
source note's most recent update. Use a standard Markdown link with the
relative URL `/?note=NOTE_ID` in note bodies. The index also accepts
absolute links to `OUTLINE_PUBLIC_URL`.

Apply the Outline note-links migration before running this MCP version.
See the [Outline README](../outline/README.md#index-existing-notes) for
backfill and rollback instructions.

## Requests and tool results

Send one JSON-RPC message per POST for both `2025-11-25` and `2026-07-28`.
JSON arrays receive HTTP 400 with JSON-RPC error `-32600` before any message runs.

OpenOak tool results include the same data in `structuredContent` and in a JSON
text block. A successful `outline_get_note` returns the complete Markdown body
in both forms. The serialized tool result can use up to 512 KiB by default, including both
forms and their JSON escaping. Kanban v2 limits the same result to 65,000 bytes
and uses pages and chunks to fit. These limits exclude the transport wrapper.

An oversized result returns `isError: true` with code `too_large`. Use a smaller
page or a filter where available. To read an oversized Outline note, open it in
OpenOutline.

## Deployment gates

Set the variables in `.env.example`, deploy Account with its additive OAuth
migration first, and then deploy this workspace as its own Vercel project with
the project root set to `apps/mcp`. Apply the Outline note revision and edit receipt migrations
before deploying the new Outline and MCP code.

Remote PostgreSQL URLs use certificate and hostname verification by default.
Set `POSTGRES_SSL_CA` only when the account database uses a private CA;
`POSTGRES_SSL_MODE=disable` is accepted for loopback development only.

Vercel Firewall policy cannot be stored in `vercel.json`. Once the MCP project is linked, stage a generous per-IP POST limit in log-only mode:

```sh
vercel firewall rules add "Observe MCP POST volume" \
  --condition '{"type":"path","op":"eq","value":"/"}' \
  --condition '{"type":"method","op":"eq","value":"POST"}' \
  --action rate_limit \
  --rate-limit-window 60 \
  --rate-limit-requests 300 \
  --rate-limit-keys ip \
  --rate-limit-action log \
  --yes
```

Review the draft with `vercel firewall diff`. Publish and observe legitimate client traffic before changing the over-limit action from `log` to `rate_limit`; Firewall changes should follow the staged log → preview enforcement → production enforcement rollout.

## Preview and undo Outline edits

Read the note with `outline_get_note` or `outline_read_note_blocks` to get its
revision. For checklist edits, use the reference from the block read.

Call `outline_preview_edit` with that revision and one operation. For example:

```json
{
  "id": "NOTE_ID",
  "revision": 4,
  "operation": {
    "tool": "outline_append_to_note",
    "markdown": "- Send the meeting notes"
  }
}
```

The operation keys match the write tool. Use `heading` and `markdown` for
`outline_insert_under_heading`, or `ref` and `checked` for
`outline_set_checklist_item`. Preview uses read scope and leaves the note
unchanged. It returns a unified Markdown diff of up to 16 KiB, a `truncated`
flag, and a `previewDigest`. If the diff is truncated, review a smaller edit.
Call the matching write tool with the same note ID, revision, and operation
fields. Add the digest and a fresh `operationId`. Apply rejects a mismatched
digest or a stale revision. The digest is optional and does not grant write
permission. To retry a write, reuse the operation ID with the same arguments.

Call `outline_list_note_edits` with `{ "id": "NOTE_ID" }` to read recent
receipts for an owned note. Pass `nextCursor` as `cursor` to continue. The list
includes receipt IDs, revisions, source, verified OAuth client ID for MCP edits,
tool, time, summary, and snapshot availability. It omits note bodies.

Call `outline_undo_edit` with `{ "receiptId": "RECEIPT_ID", "operationId": "UNDO_ID" }`.
Undo needs write scope and a retained earlier body. It restores the text as a
new revision and records a receipt. It succeeds only while the result revision
is still current. For a stale edit, open **AI edits** in the app to recover
the earlier body as a separate note. A note keeps earlier bodies for its last
10 recorded AI edits that changed the text. Undo receipts do not use those slots.
Permanent deletion removes the note's receipts and earlier bodies.

### OpenOutline daily notes

Call `outline_open_daily_note` with a local calendar date such as
`{"date":"2026-12-08"}`. The client chooses the date for the user's time zone.
The default call requires `openoak:read` and returns `not_found` if there is
no note. Set `create: true` to find or create the note with
`openoak:write`. A successful lookup returns `found` and the note, including
its Markdown body and revision. The tool returns `trashed` if the date
belongs to a note in Trash. Restore that note in OpenOutline or permanently
delete it to free the date.
