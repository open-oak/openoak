# Working on OpenOak with AI agents

OpenOak welcomes AI-assisted contributions. When you prepare a pull request,
explain what changed for the user, how you tested it, and what still needs
verification.

## Choose the workspace

- Change app behavior in the matching directory under `apps/`. For an MCP tool
  change, start in `apps/mcp/` and check the app operation that the tool calls.
- Before editing `shared/`, find the apps that import the code. Test each
  affected app. Todo, Kanban, and Outline can run independently with local
  accounts or together with OpenOak Account. Preserve both sign-in modes.
- Product landing pages have two copies. For example, an OpenTodo landing
  page change belongs in both `websites/opentodo/` and `websites/openoak/todo/`.
  Keep links correct at each site's base path and run `npm run check:sites`.
- For a service worker or offline page change, edit its source in `shared/pwa/`,
  then run `npm run generate:pwa` and `npm run test:pwa`. See [PWA support](docs/PWA.md).

## Run and verify a change

Use Node.js 22.18.0 or later in the 22.x series. Run commands from the
repository root so npm uses the shared lockfile. For a fresh checkout, run
`npm ci` and `npm run generate`. Browser tests also need
`npx playwright install chromium`.

Start with the affected workspace. For example, run `npm run dev:todo` to
open OpenTodo locally and `npm test --workspace=@openoak/todo` to run its
tests. Use [Self-hosting](docs/SELF_HOSTING.md) for database and environment
setup and [Contributing](CONTRIBUTING.md) for the full repository checks.

For changes to sharing or account ownership, test with two synthetic users.
Check what the second user can access before and after sharing is revoked.
Run database integration tests against disposable PostgreSQL databases.
The tests create and drop schemas.

## Interface preferences

- Use plain link and button labels without decorative arrow glyphs or arrow icons.
- Keep AI setup and management together under one “AI connections” entry, with “Setup” and “Connected services” tabs.
