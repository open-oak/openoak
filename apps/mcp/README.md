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

Read a note with `outline_get_note`. Pass its `revision` to
`outline_update_note` or `outline_delete_note`. Clients can still pass
`expectedUpdatedAt`. If a client passes both values, both must match.
Create, update and successful Trash results return a revision.

A stale write returns a conflict with the current revision, title, body and
timestamp in `error.details.current`. Read the latest note and reconcile the
changes before retrying. Bodies above 80,000 characters return a validation
error.

## Deployment gates

Set the variables in `.env.example`, deploy Account with its additive OAuth
migration first, and then deploy this workspace as its own Vercel project with
the project root set to `apps/mcp`. Apply the Outline note revision migration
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

### OpenOutline daily notes

Call `outline_open_daily_note` with a local calendar date such as
`{"date":"2026-12-08"}`. The client chooses the date for the user's time zone.
The default call requires `openoak:read` and returns `not_found` if there is
no note. Set `create: true` to find or create the note with
`openoak:write`. A successful lookup returns `found` and the note, including
its Markdown body and revision. The tool returns `trashed` if the date
belongs to a note in Trash. Restore that note in OpenOutline or permanently
delete it to free the date.
