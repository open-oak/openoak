# OpenOutline recipes for AI assistants

Connect your assistant from [AI connections setup](https://openoak.org/mcp/) in OpenOak Account. Reading needs the `openoak:read` scope. Editing needs `openoak:write`. The examples use a sample note and synthetic values.

## Find and read a note

1. Call `outline_list_notes` with `{"query":"garden plan","limit":10}`. Search matches a case-insensitive substring in the title or stored body. Escape PostgreSQL wildcard characters `%` and `_` with a backslash for a literal match (for example, `{"query":"50\\% shade"}`).
2. If the result includes `nextCursor`, pass its value as `cursor` on the next call. Keep the query, folder filter, and limit the same. Stop when you find the note or the result has no `nextCursor`.
3. Pick the note by its ID. Ask the user which note to use if several match. Call `outline_get_note` with `{"id":"note-garden"}`. The list gives a plain-text excerpt of up to 240 characters from the start of each note. Use the full Markdown `body` and its version from that read for edits.

## Append a section

Suppose the full body is `- [ ] Water seedlings` and the read returns `updatedAt` of `2026-07-14T10:00:00.000Z`. Append the new heading and text. Send the complete result to `outline_update_note` with `updatedAt` from your last read as `expectedUpdatedAt` (or send `revision`, where the tool offers it).

```json
{
  "id": "note-garden",
  "expectedUpdatedAt": "2026-07-14T10:00:00.000Z",
  "body": "- [ ] Water seedlings\n\n## Weekend plan\n\nMove the pots into shade."
}
```

Sending `body` replaces the entire body. On a version conflict, read the note again, check whether the intended section is already present, and reapply the edit to the latest body if needed. Use the version from the new read. After a lost response, read before retrying so you can avoid appending twice.

## Toggle a checklist item

Read the note again. To mark “Water seedlings” complete, find the exact checklist line and change `- [ ] Water seedlings` to `- [x] Water seedlings`. Keep the rest of the Markdown and send the full body with the version from that read. If the label occurs more than once, use the surrounding text to identify the item or ask the user.

On conflict, read again and check the same item. If it is already checked, the requested change is complete. If the item changed and you cannot identify it, ask the user before writing.
