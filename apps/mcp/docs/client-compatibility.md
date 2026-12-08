# MCP client compatibility gate

Run this gate against a Preview deployment with a dedicated test account before enforcing a new CSP/OAuth policy or declaring the tool contract stable. Never store the account password or access token here.

## OAuth scope upgrades

The first HTTP 401 challenge advertises `openoak:read` and the protected-resource metadata URL.
A valid write call with a read-only token receives HTTP 403 with
`error="insufficient_scope"` and `scope="openoak:write"`. A read call without
`openoak:read` receives the same error with the read scope.

On step-up, request the union of the earlier scopes and the scope in the
challenge. For example, upgrade `openoak:read offline_access` to
`openoak:read offline_access openoak:write`. Obtain consent and retry the
original call with the new token. Limit retries. Use the client's consent or
connection settings if it has no automatic step-up. A client that fixes the
registered scopes must permit both OpenOak scopes at registration. Request
`offline_access` from Account if the client needs a refresh token.

Account publishes RFC 9207 issuer support in both discovery documents. Codex
CLI 0.174.0 preserves `iss` from its callback and validates it before exchanging
the code. The tagged regression tests cover a matching, missing and mismatched
issuer. Codex CLI 0.143–0.146 had a callback issue and should be upgraded.
This check used source and release notes.
[Codex 0.174.0 release](https://github.com/openai/codex/releases/tag/rust-v0.174.0)
· [Tagged callback code and tests](https://github.com/openai/codex/blob/rust-v0.174.0/codex-rs/rmcp-client/src/perform_oauth_login.rs)

## Local route conformance

Run these commands from the repository root. The fixture binds to
`127.0.0.1:3962` and uses the OpenOak HTTP handler with a synthetic bearer token.
It runs without product data or a live OAuth issuer. Each command stops the
fixture on exit. Pass `-- --output-dir /path/to/results` to keep per-check results.

| Command | Official suite | Result on 2026-12-09 |
| --- | --- | --- |
| `npm run test:conformance:2025-11-25 --workspace=@openoak/mcp` | `0.1.16`, active suite filtered to 2025-11-25 | 5 passed, 25 failed, 1 warning |
| `npm run test:conformance:2026-07-28 --workspace=@openoak/mcp` | `0.2.0-alpha.12`, frozen 2026-07-28 requirements | 71 passed, 34 failed, 3 skipped, 4 warnings in scored scenarios |

The legacy initialization, ping, tool list and loopback Host/Origin checks
passed. The legacy multi-stream check warned that stateless OpenOak has no
session ID. The modern standard-header probes passed all 14 checks. The full
suites expect reference-server tools and optional features. Their failures
cover diagnostic tools, completion, prompts, resources, logging, progress,
sampling, elicitation and multi-round requests. The July CLI also ran 13
unscored scenarios. Those checks had 28 passes, 36 failures, and 1 skip. They
cover the Tasks extension and pending tests that expect a JSON Schema
diagnostic tool or `x-mcp-header` parameters.

PR #31's July smoke run on alpha.11 reported seven failures. Four were missing
diagnostics for undeclared capability rejection, HTTP 400 for that rejection,
request-scoped streaming, and opt-in logging. Three were cache-hint probes
for `prompts/list`, `resources/list`, and `resources/templates/list`. OpenOak
advertises tools and returns method-not-found for unsupported RPCs. The
discovery and tool-list cache hints passed. The fixed tool catalog now
advertises `listChanged: false`, so the suite skips its notification check.
The same seven failures reproduced in the July smoke scenarios on alpha.12.
[PR #31](https://github.com/open-oak/openoak/pull/31)
· [Official conformance suite](https://github.com/modelcontextprotocol/conformance)

The existing `test:conformance` and `test:conformance:next` commands run the
short scenario sets on the same route. Use the full commands above for a
release report. Use `npm run test:oauth --workspace=@openoak/account` with
`ACCOUNT_TEST_DATABASE_URL` set to a disposable database for the Account
scope-upgrade and refresh test.

## Required procedure

For each client, open its connection settings and enter the MCP resource URL
for the deployment under test. Complete OAuth with the matching Account issuer
and grant read-only access.
See the [client setup guide](https://openoak.org/mcp/) for client controls.

1. Run `openoak_connection_status`.
2. List and search existing test data.
3. Make a write call and confirm the client requests step-up. Confirm the new token can still read. Create, update, move where applicable, and delete disposable Outline, Todo, and Kanban records.
4. Cause one safe concurrency conflict with a stale timestamp or revision and confirm it does not overwrite data.
5. Refresh or restart the client and confirm the connection survives through its refresh token.
6. Open `/connected-ai?tab=services` on the Account issuer for this deployment.
   Revoke the connection and confirm its next call fails.

## Result record

| Client family | Version | OAuth | Read | Write/delete | Conflict | Refresh | Revoke | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Codex / ChatGPT | Pending deployment | Pending | Pending | Pending | Pending | Pending | Pending | Public guide prepared |
| Claude Code / Desktop | Pending deployment | Pending | Pending | Pending | Pending | Pending | Pending | Public guide prepared |
| VS Code / Copilot | Pending deployment | Pending | Pending | Pending | Pending | Pending | Pending | Public guide prepared |
| Cursor desktop / CLI | Pending deployment | Pending | Pending | Pending | Pending | Pending | Pending | Public guide prepared |

Record exact client versions, whether a tool-catalog refresh or new task was required, and the smallest client-specific workaround. A workaround that requires an API key, local proxy, or manual OAuth registration fails this gate.
