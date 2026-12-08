<p align="center">
  <a href="https://www.openoak.org">
    <img src="./websites/openoak/icon-192.png" width="80" height="80" alt="OpenOak logo">
  </a>
</p>

<h1 align="center">OpenOak</h1>

<p align="center">Open-source apps for tasks, project boards, and notes.</p>

<p align="center">
  <a href="https://todo.openoak.org">OpenTodo</a> ·
  <a href="https://kanban.openoak.org">OpenKanban</a> ·
  <a href="https://outline.openoak.org">OpenOutline</a> ·
  <a href="https://account.openoak.org">Account</a> ·
  <a href="./apps/mcp/README.md">MCP</a> ·
  <a href="#documentation">Docs</a>
</p>

![Dark-mode OpenKanban garden board and OpenTodo grocery list, with light-mode OpenOutline trip notes and OpenTodo on a phone. Each view uses a different wallpaper.](./.github/readme/hero.webp)

OpenOak helps you plan your day, see what is moving on a project, and keep
notes you can find again. One OpenOak Account signs you in to all three hosted
apps. You can also run each app on its own with local accounts.

## What you get

- **Plan your day with OpenTodo.** Pick tasks for a date in My Day, see upcoming tasks in Planned, and set regular tasks to repeat.
- **See progress in OpenKanban.** Move cards across lists, track steps with checklists, and choose which list marks cards as done.
- **Organize notes in OpenOutline.** Keep notes in folders, nest lists, and check off items. Import Markdown and export notes as Markdown or OPML.
- **Bring your tasks with you.** Import supported Microsoft To Do exports. Back up your owned OpenTodo lists as JSON and restore them on another instance.
- **Connect an AI assistant.** Use the OpenOak MCP server to find and work with tasks, boards, and notes. Choose read access and authorize write actions when needed.

## Moving from Microsoft To Do?

The Microsoft To Do apps retire on 30 June 2027. The
[OpenTodo migration guide](https://www.opentodo.org/microsoft-to-do-alternative)
shows how to move tasks and lists and what the import keeps.

## Install and run

### Use the hosted apps

Open [OpenTodo](https://todo.openoak.org), [OpenKanban](https://kanban.openoak.org),
or [OpenOutline](https://outline.openoak.org) in your browser. You can
[install each app](docs/PWA.md) on a compatible desktop or phone. Kanban can open
saved boards and queue edits offline. Todo and Outline need a connection to load
and save data.

### Self-host

Follow the [self-hosting guide](docs/SELF_HOSTING.md) to set up an app with its own
PostgreSQL database and local accounts. OpenTodo also has a
[standalone Docker Compose setup](docs/SELF_HOSTING.md#run-with-docker).
Self-hosting is community supported. Running the
[shared suite](docs/SELF_HOSTING.md#run-the-shared-suite) with OpenOak Account
takes additional setup.

### Develop locally

Use Node.js 22.x (22.18.0 or later), npm, and PostgreSQL 17. Clone the full
repository so the apps can use the shared code and root lockfile. Run
`npm ci` and `npm run generate` from the repository root. Follow the
[self-hosting guide](docs/SELF_HOSTING.md#quick-start-with-one-app) to configure
the app database and apply its migrations. Then run one of these commands.

```sh
npm run dev:todo
npm run dev:kanban
npm run dev:outline
```

Local accounts work without a hosted OpenOak account or an email service.

## What are you selling?

Nothing. The hosted apps are free to use and carry no ads. OpenOak does not
sell personal data or use behavioral analytics. The service keeps basic
request and security logs to operate the apps and prevent abuse.
Read the [privacy notice](https://www.openoak.org/legal/#account) for details.

## How this is built

AI coding agents, including Claude Code and Codex, help build a substantial
part of OpenOak. Commit messages use `Co-Authored-By` trailers to credit their
contributions. Maintainers review and merge every change.

## Documentation

- [Self-hosting](docs/SELF_HOSTING.md)
- [App installation and offline support](docs/PWA.md)
- [Connect an AI assistant](apps/mcp/README.md)
- [Release and recovery](docs/RELEASE.md)
- [Database architecture](docs/DATABASE.md)

### Repository layout

| Workspace | Product | Hosted service |
| --- | --- | --- |
| [`apps/todo`](apps/todo) | OpenTodo | [todo.openoak.org](https://todo.openoak.org) |
| [`apps/kanban`](apps/kanban) | OpenKanban | [kanban.openoak.org](https://kanban.openoak.org) |
| [`apps/outline`](apps/outline) | OpenOutline | [outline.openoak.org](https://outline.openoak.org) |
| [`apps/account`](apps/account) | OpenOak Account | [account.openoak.org](https://account.openoak.org) |
| [`apps/mcp`](apps/mcp) | OpenOak MCP server | [mcp.openoak.org](https://mcp.openoak.org) |
| [`shared/`](shared) | Shared app code | |
| [`websites/`](websites) | Static product sites | [www.openoak.org](https://www.openoak.org), [www.opentodo.org](https://www.opentodo.org) |

The static sites in `websites/openoak`, `websites/opentodo`,
`websites/openkanbanboard`, and `websites/openoutline` deploy separately from
the apps. The earlier app and website repositories are historical archives.

## Contributing

Send app, website, infrastructure, and shared code changes to this repository.
Read the [contribution guide](CONTRIBUTING.md) and [code of conduct](CODE_OF_CONDUCT.md)
before opening a pull request. Use the [security policy](SECURITY.md) to report
a vulnerability privately.

## License

The source code uses [AGPL-3.0-or-later](LICENSE). The hosted service has
[separate terms](https://www.openoak.org/legal/).

The bundled Inter font uses the SIL Open Font License 1.1. The
`@fontsource-variable/inter` package includes the font's license and attribution.
