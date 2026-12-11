# Contributing to OpenOak

Submit app, website, and shared-code changes to the
[OpenOak repository](https://github.com/open-oak/openoak). Keep each change
focused on the behavior it affects. Follow the
[Code of conduct](CODE_OF_CONDUCT.md).

## Fresh checkout

1. Clone the repository and enter its root.

   ```sh
   git clone https://github.com/open-oak/openoak.git
   cd openoak
   ```

2. Use Node.js 22.x (22.18.0 or later). If you use nvm, run `nvm install`
   and `nvm use` to select the major version in `.nvmrc`.

3. Install dependencies, generate Prisma clients, and install the Chromium
   browser for Playwright.

   ```sh
   npm ci
   npm run generate
   npx playwright install chromium
   ```

   If Chromium reports missing Linux libraries, use
   `npx playwright install --with-deps chromium`.

4. Run the repository checks from the root.

   ```sh
   npm run lint
   npm run typecheck
   npm test
   npm run check:sites
   npm run check:security
   ```

5. Follow [Self-hosting](docs/SELF_HOSTING.md) to configure and run an app.
   Use `npm run build --workspace=@openoak/kanban` for a production build of
   one workspace, or `npm run build` after configuring all the workspaces.
   Test changes to `shared/` in each app they affect.

## Shared UI

- Import primitives from `@openoak/shared/ui/*` and `cn` from
  `@openoak/shared/lib/utils`. Put app chrome, reusable interaction hooks,
  theme code, and common labels in `shared/chrome`, `shared/hooks`,
  `shared/theme`, and `shared/copy.ts`.
- For a new shared shadcn primitive, use an app's `components.json` to
  generate it in a temporary checkout. Move the primitive and any new
  shared dependencies into `shared/ui`. Update the generated imports and
  add runtime dependencies to `shared/package.json`. Use the shared package
  imports in each app. Keep app-specific components in the app.
- Use app CSS for domain surfaces. Use the tokens in
  `shared/styles/tokens.css` for colors. If a domain feature needs a fixed
  palette, record the exact declaration and the reason in
  `scripts/ui-color-allowlist.json`.
- Use sentence case for labels and keep product names. Use plain text in
  link and button labels. Record functional arrow icons, such as a
  disclosure state or sort direction, in `scripts/check-ui-parity.mjs`.
- Run `npm run check:ui-parity` for shared component names, CSS colors,
  and arrow decorations. Run `npm run test:a11y` for signed-out app pages
  and landing pages. To verify the signed-out pages with existing
  production builds, set `OPENOAK_A11Y_PRODUCTION=1`.

## Wallpaper assets

Update wallpaper images, thumbnails, and blur variants in
`shared/appearance/wallpapers`. Run `npm run generate:wallpapers` and commit
the copies in each app's public directory. The root `npm test` command
checks that the copies match.

## Optional database integration tests

Provision a dedicated test database using the [database setup steps](docs/SELF_HOSTING.md#quick-start-with-one-app).
Set the relevant test URL to that disposable database. For example, run
the Kanban migration and operation tests with:

```sh
export KANBAN_TEST_DATABASE_URL='postgresql://openoak_app:PASSWORD@127.0.0.1:5432/openoak_test'
npm run test:migration --workspace=@openoak/kanban
npm run test:operations --workspace=@openoak/kanban
```

These tests create and drop schemas. See the
[CI migration job](.github/workflows/ci.yml#L46) for more test commands and
the `ACCOUNT_TEST_DATABASE_URL` and `SUITE_TEST_DATABASE_URL` settings.
Use synthetic data and keep integration tests away from production databases.

## UI screenshot baseline

Install the dependencies, Prisma clients, and Chromium as described above.
Set `SUITE_TEST_DATABASE_URL` to a disposable database on local PostgreSQL.
You can override this per app with `TODO_TEST_DATABASE_URL`,
`KANBAN_TEST_DATABASE_URL`, `OUTLINE_TEST_DATABASE_URL`, or
`ACCOUNT_TEST_DATABASE_URL`. The database role needs permission to create
schemas. The runner migrates and removes a separate schema for each app.

```sh
npm run ui:screenshots -- --out ./baseline-before
npm run ui:screenshots -- --compare ./baseline-before ./baseline-after
```

Capture into a directory without PNG files. The default is
`.ui-screenshots/<git-sha>/`, which Git ignores. The runner starts and stops
one Next.js development server at a time on ports 3910–3919. Development
mode supports Account's local verification log and avoids four production
builds. Next.js may generate app-level `AGENTS.md` and `next-env.d.ts`
files during startup. Todo, Kanban, and Outline use standalone sign-in.
Account uses a local verification link and sends no email.

The runner captures light and dark browser preferences at 390, 820, and
1280 px wide and 900 px high. It captures mobile sidebars at 390 px and
also at 820 px for Kanban. Account screens keep
their app-defined colors. For consistent results, use the same OS, fonts,
and Chromium version. Comparison checks byte equality and reports the
percentage difference in PNG file size.

## Pull requests

Describe the problem, the resulting behavior, and the checks you ran.
Include migration and rollback notes when applicable. Keep credentials,
production data, and database dumps outside the repository. Send security
reports through the [private reporting instructions](SECURITY.md).

Preserve authorization, account ownership, local drafts, retry behavior, and
recovery. Add behavior tests when these guarantees change. Document changes
to the public API. See [Release and recovery](docs/RELEASE.md) for deployment
steps.
