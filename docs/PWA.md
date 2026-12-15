# OpenOak progressive web apps

Todo, Kanban, Outline and Account each install from their own origin with a
stable manifest ID, standalone display, emoji launcher icons, a separate
maskable icon and an Apple touch icon. Their existing emoji SVG favicons remain
the browser icons: ✅ Todo, 📋 Kanban, 📝 Outline and 🌳 Account.

`shared/pwa/` owns the app metadata, install controls, offline templates and
service-worker behavior. Run `npm run generate:pwa` after changing the worker,
app descriptions or offline templates. Generated workers and public offline
pages are checked in so normal workspace builds and deployments need no extra
generation step. `npm run test:pwa` checks freshness, manifests, icon dimensions,
Chromium installation criteria, offline navigation, cache isolation and updates.
After building all four app workspaces, `npm run test:pwa:apps` checks their
production pages, HTTP headers, automatic registration, install controls,
iOS instructions and offline fallback accessibility. CI runs both suites.

Run `npm run generate:pwa:icons` with Playwright Chromium and the Noto Color Emoji
font installed to regenerate the PNGs. Maskable icons keep the glyph within the
central safe area and Apple icons use an opaque background. Existing Todo icon
URLs are updated too, for installed apps that retain older manifest metadata.

Service workers register in production on public and authenticated app pages.
Installation controls use the browser's install prompt where supported, with
Share / Add to Home Screen instructions on iOS. The offer is a small chip that
appears from the second day an app is used on a device. Standalone windows
hide it, and a dismissal lasts on that device. Users can still install from
the browser menu.
Account hides installation prompts, including the browser's automatic prompt.
Users can still install Account from their browser menu.

The worker cache contains public offline pages, icons and versioned static
assets. Account data, authenticated HTML, API responses, server actions and
mutation requests use the network. Legacy Todo HTML caches are removed when
the new worker activates. Runtime asset caches have a 96-entry limit. Worker
scripts use stable URLs with HTTP caching disabled and `updateViaCache: none`.

Kanban retains its public offline shell and device-persisted board/edit queue
in modular mode. The shell's scripts are cached before replacing its HTML.
Todo, Outline and Account provide a reconnect page for offline navigation;
their server-action editing and account management require a connection.
Open editors stay open through connection changes. Outline stores pending edits
to existing notes in IndexedDB. Reconnect and open the note with the same
account to recover its draft after an offline reload. See
[OpenOutline saving](../apps/outline/README.md#saving).

Updates install in the background. While online, an open app window asks the
waiting worker to activate. The worker never serves cached app pages, so open
pages keep running with their unsaved changes; no notice or reload is needed.
Offline windows leave the update waiting until the connection returns, so a
Kanban board in use offline keeps its cached shell. Updates are also checked
when an app returns to the foreground with a connection.

The marketing websites retain their separate landing-page manifests. MCP is a
backend service and has no installable UI.

## OpenTodo quick add

Open `/?add=<URL-encoded text>&list=<optional list ID>` to review a task
before saving. An unavailable list falls back to Tasks. A link within the text
stays in the task title, up to 255 characters.

OpenTodo installed from Chrome on Android can receive text and links from the
share sheet. The composer uses shared text, or the shared title if the text is
empty, and appends a separately shared URL when space allows. iOS does not
support receiving shares in installed PWAs. On platforms that support launcher
shortcuts, New task opens a blank composer and My Day opens the daily list.
