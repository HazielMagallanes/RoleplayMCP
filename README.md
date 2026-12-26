# RoleplayMCP

**Your AI writes the story. RoleplayMCP remembers the world.**

RoleplayMCP is a local-first campaign codex and MCP memory for tabletop-style roleplay with AI agents. Play with OpenCode or any MCP-capable agent while keeping every character, relationship, faction, clue, stat, item and consequence in canon — across sessions.

No cloud account. No repeated lore dumps. Your campaign stays yours.

[![M8ven Score](https://m8ven.ai/badge/mcp/hazielmagallanes-roleplaymcp-gvfdtz?v=84f94db2701f5a966b1942744b0dbb72)](https://m8ven.ai/mcp/hazielmagallanes-roleplaymcp-gvfdtz?s=readme)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Node.js 24+](https://img.shields.io/badge/Node.js-24%2B-5fa04e.svg)](https://nodejs.org)
[![MCP tools: 41](https://img.shields.io/badge/MCP%20tools-41-7c3aed.svg)](docs/mcp-tools.md)
[![Local-first](https://img.shields.io/badge/local--first-0f766e.svg)](#private-and-local-by-default)

**English** · [Español](translations/es/README.md)

![Phantom of Universe 7 campaign overview showing the world state, characters, factions and recent scenes](docs/assets/overview.png)

[Download](#download) · [Why RoleplayMCP](#why-roleplaymcp) · [Try it in a minute](#try-it-in-a-minute) · [Play with your agent](#play-with-your-ai-agent) · [What's inside](#whats-inside) · [Docs](#documentation)

## Download

Install the self-contained app in one command. RoleplayMCP bundles its own Node.js and PostgreSQL runtime, so you do **not** need Docker, Docker Compose, WSL, Node.js, pnpm, Git, administrator rights or system services.

**Linux or macOS (x64 or arm64):**

```bash
curl -fsSL https://github.com/HazielMagallanes/RoleplayMCP/releases/latest/download/install.sh | sh
```

**Windows x64 (PowerShell):**

```powershell
irm https://github.com/HazielMagallanes/RoleplayMCP/releases/latest/download/install.ps1 | iex
```

The installer verifies SHA-256 checksums, installs per user, starts a loopback PostgreSQL with a random password, applies migrations, adds a RoleplayMCP icon to your Desktop and app menu/Start Menu, and configures OpenCode automatically with bundled absolute paths. RoleplayMCP opens in its own native Tauri desktop window with the embedded codex; browser hosting remains available only as an explicit advanced deployment (`roleplaymcp web` or Docker Compose). Unsigned Windows/macOS packages may show an OS warning until signing is configured.

- [Installation, updates, uninstall, backups and security notes](docs/install.md)
- [Explicit web hosting for advanced deployments](docs/web-hosting.md)
- **TODO / roadmap:** automatic setup for more AI agents (Claude Code, Codex CLI, Cursor, Windsurf), desktop auto-updates and code signing; OpenCode is configured automatically today.

## Why RoleplayMCP

AI agents are brilliant improvisers and terrible record keepers. Once the context window runs out, NPCs forget their names and last night's choices stop mattering. RoleplayMCP gives your agent a real memory — and gives you a codex you will actually want to open.

- **A memory your agent can use.** 41 MCP tools cover campaigns, characters, relationships, factions, events, stats, skills, items, inventory and world state. Names and aliases resolve naturally; ambiguous references come back with candidate IDs.
- **One atomic save per turn.** When the fiction changes, the agent calls `turn_commit` once. Stats, inventory, skills, relationships, faction standing, world sections and time apply together in a single PostgreSQL transaction — and retries are deduplicated.
- **A campaign you can see.** The desktop codex turns your canon into character sheets, hero placeholder and portrait cards, faction emblems, item and skill cards, a curated timeline, world pages and a searchable, paginated campaign view.
- **Chat inside the campaign.** The desktop app includes a Campaign Chat page backed by your local OpenCode installation: one persistent session per campaign, streaming replies and tool activity, permission approvals and OpenCode question forms. Existing campaigns can link an already-running OpenCode session without modifying it (or start a new dedicated chat), and can switch sessions later with confirmation. Browser hosting keeps chat disabled, and no provider keys are stored by RoleplayMCP.
- **Rules that fit your table.** Freeform per-campaign stats, skills, items, relationships and factions work for D&D, Call of Cthulhu or a system you invented last night.
- **Art when you want it, safely.** Agents can illustrate NPCs, factions, items and skills through `image_attach`. Each campaign has its own editable allowed-domain list; remote fetches are deny-by-default unless a campaign opts into allowing any public host with a confirmation and persistent warning. Private addresses stay blocked, and player-character portraits remain user-uploaded only.

## Try it in a minute

To run from source or contribute, you will need **Node.js 24+**, **pnpm 11** and **Docker + Docker Compose**.

```bash
pnpm install
pnpm bootstrap     # start local PostgreSQL on 127.0.0.1:55432 and apply migrations
pnpm seed:demo     # optional: load the demo campaign
pnpm dev           # development UI in the browser: API on :4317 + Vite on :5173
```

Open <http://127.0.0.1:5173> to develop the shared React UI in a browser. End users should use the packaged desktop app above; `pnpm dev` and `roleplaymcp web` are development or explicit web-hosting workflows. Defaults work without a `.env`; copy `.env.example` when you want to change ports, paths or the default campaign.

**Prefer containers for browser hosting?**

```bash
docker compose --profile app up -d --build
```

Open <http://127.0.0.1:4317>. Compose is an explicit web-hosting deployment: it publishes the port on loopback only and applies migrations on startup.

## Play with your AI agent

### OpenCode (recommended)

The [Download](#download) installer configures OpenCode automatically using the bundled runtime. From a source checkout, RoleplayMCP ships with an installer for a dedicated **Roleplay** agent. It builds the MCP server, backs up your OpenCode config, adds the local stdio server, installs the Roleplay agent and transcript-import skill, and scopes the roleplay tools to that agent. Build, Plan and other agents never see them.

Quit every OpenCode window first — an open TUI restarts the background service, so stopping the service alone is not enough.

```bash
opencode service stop
pnpm opencode:install            # optional dry run: print the exact changes
pnpm opencode:install --apply    # back up config and install the agent + MCP server
```

If `opencode:install --apply` reports that a TUI is still restarting the service, close that window and retry. Existing providers, MCP servers, plugins and secrets are preserved.

Open OpenCode, choose the **Roleplay** agent and start playing:

- `/roleplay:new_campaign` — set up the setting, premise, PCs, stats, skills, items and factions.
- `/roleplay:start_session` — load context, get a recap and pick up where you left off.
- `/roleplay:end_session` — commit outstanding state, record the session and update open threads.

The desktop app also ships a native **Chat** page for each campaign. It talks to
your locally installed and signed-in OpenCode through a private loopback server
started by the app sidecar, keeping one persistent session per campaign with
streaming replies, tool activity, permission approvals and question forms.
Existing campaigns can choose an already-running OpenCode session to follow
without modifying it, or start a new dedicated chat; sessions can be switched
later with confirmation. Set `ROLEPLAY_OPENCODE_BIN` if `opencode` is not on
`PATH`; browser hosting keeps chat disabled. See
[docs/adr/0039-desktop-campaign-chat/README.md](docs/adr/0039-desktop-campaign-chat/README.md)
and [docs/adr/0040-existing-opencode-session-linking/README.md](docs/adr/0040-existing-opencode-session-linking/README.md).

Roleplay-only play needs PostgreSQL, not the desktop window or web server. The packaged installer opens the Tauri desktop app via `roleplaymcp start`. From a checkout, `pnpm dev` runs the shared React UI in a browser for development, while `roleplaymcp web` is the explicit browser-hosting mode. Add the optional persistence enforcer after the base setup works with `pnpm opencode:install --apply --with-plugin`.

See [docs/opencode-agent.md](docs/opencode-agent.md) for the permission model, global-mode caveat and remote HTTP setup.

### Other MCP clients

Automatic setup for Claude Code, Codex CLI, Cursor and Windsurf is a **TODO**; OpenCode is the only agent configured automatically today. To wire another MCP client manually, run `pnpm dev`, or run `pnpm build` and then `pnpm start:web`, and point a stateless Streamable HTTP client at:

```text
http://127.0.0.1:4317/mcp
```

Or build and use the stdio binary with `pnpm start:mcp`. When `ROLEPLAY_API_TOKEN` is set, send `Authorization: Bearer <token>`. See [`integrations/opencode/`](integrations/opencode/) for configuration examples.

## A look inside the codex

| Character sheets                                                                                                              | Factions, relations and reputation                                                                                              |
| ----------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| ![Frieza character sheet in the RoleplayMCP codex showing portrait, story, stats and skills](docs/assets/character-sheet.png) | ![Frieza Force faction detail in the RoleplayMCP codex showing ideology, goals, resources and members](docs/assets/faction.png) |

The codex is a native desktop app with an embedded React UI (the same UI is available for explicit web hosting): browse a campaign overview, filter and paginate every catalogue, open full character and faction sheets, inspect inventories and relationships, review the timeline and tune the campaign palette. The screenshots show a real campaign, _Phantom of Universe 7_.

![Campaign timeline in the RoleplayMCP codex showing dated milestones, scenes, locations and tags](docs/assets/timeline.png)

## What's inside

- **Campaign memory.** Capture a premise, rolling `story_so_far`, in-world year and date label, time of day, Markdown world sections, recent scenes, the latest committed turn and campaign counts. `campaign_context` loads it all for the agent at session start.
- **Characters that grow with the story.** PCs and NPCs carry status, aliases, tags, importance, summaries, backstories, appearance and freeform stats with per-character caps. Skills gain mastery and derived ranks; inventories track quantities, equipped state and notes; relationships are directed with affinity, trust and notes; every sheet can show shared history.
- **Factions with teeth.** Record ideology, goals, current agenda, resources, influence, standing, members with ranks and active/former state, relationships with other factions and reputation toward individual characters.
- **A timeline without clutter.** `turn_commit` writes hidden turn events for audit and retries; `event_record` writes the scenes, milestones and session logs you want to see. Filter by character, faction, kind or text, with cursor pagination and prose previews.
- **Agent-assisted art with safe defaults.** `image_attach` accepts a direct HTTPS URL, a source page with an Open Graph image, or a file under `ROLEPLAY_IMPORT_DIR`. Remote agent fetches require the host in `ROLEPLAY_IMAGE_ALLOWED_HOSTS` unless the user enables the per-campaign opt-out in Settings, which asks for confirmation and shows a warning. Private, loopback and link-local addresses are always blocked; images are capped, validated and re-encoded as WebP with source and credit stored. PC portraits can only be uploaded or removed through the desktop app UI.
- **Themes and two languages.** Switch between Slate, Arcane, Ember, Verdant, Astral, Frost, Sanguine and Parchment presets, or shape a custom palette with validated 4.5:1 contrast, bundled fonts and optional texture. The interface and theme editor are available in English and Spanish, and the agent can apply a campaign palette with `campaign_set_theme`.
- **Bring an existing campaign from a chatbot.** The `import_from_transcript` prompt lets an agent read an exported ChatGPT, Claude or Gemini transcript under `data/imports/`, produce an extraction report, and import the canon in a confirmable order.
- **Optional persistence nudge.** For OpenCode users who want extra assurance that a dirty turn gets committed, the enforcer plugin watches roleplay sessions and queues a reminder when a roleplay turn changes state without `turn_commit`.

## Private and local by default

RoleplayMCP is built to run on your machine, not as a hosted service.

- **Localhost by default.** The desktop app embeds the UI and talks only to a loopback API; PostgreSQL runs locally, and media lives in your per-user data directory. There is no cloud account or hosted database to sign up for. Explicit browser hosting binds to `127.0.0.1` by default and is documented under [web hosting](docs/web-hosting.md).
- **Token-ready when you cross a boundary.** `ROLEPLAY_API_TOKEN` is optional on loopback and required for a specific non-loopback bind host. The browser exchanges it for an HttpOnly session cookie; agents send it as a Bearer header. Token length and origin requirements are enforced.
- **Hardened image handling.** Downloads use HTTPS only, public DNS/address validation, redirect revalidation and deadlines. Uploads are checked for type and size, re-encoded with `sharp`, and subject to a global 512 MB media quota. SVG/PDF inputs are rejected.
- **Scoped agent access.** Host and mutation-origin allowlists, shared auth-failure budgets, request rate limits, campaign-scoped database integrity triggers and the OpenCode agent's narrow import-file permissions reduce blast radius.
- **Prose stays out of logs.** Campaign summaries and story text are not logged; database errors and request logs redact sensitive details.
- **Pre-1.0, local-first, single-user.** Do not expose the app publicly without TLS, a reverse proxy and your own authentication layer. See [SECURITY.md](SECURITY.md) and [docs/operations.md](docs/operations.md) for the full security and hardening model.

## Documentation

### Use RoleplayMCP

- [Install, update and uninstall](docs/install.md)
- [MCP tools and prompts](docs/mcp-tools.md)
- [Importing campaigns from chatbots](docs/importing.md)
- [Theming and accessibility](docs/theming.md)
- [OpenCode Roleplay agent](docs/opencode-agent.md)
- [OpenCode persistence plugin](docs/opencode-plugin.md)

### Run and develop

- [Explicit web hosting for advanced deployments](docs/web-hosting.md)
- [Operations, configuration and backups](docs/operations.md)
- [HTTP API and OpenAPI](docs/api.md) — live spec at `/api/openapi.json`, interactive docs at `/api/docs`
- [Architecture](docs/architecture.md)
- [Testing architecture](docs/testing.md)
- [Architecture Decision Records](docs/adr/)
- [Contributing](CONTRIBUTING.md) · [Code of Conduct](CODE_OF_CONDUCT.md) · [Security](SECURITY.md) · [Changelog](CHANGELOG.md)
- [Translations](translations/README.md)

<details>
<summary>Developer command reference</summary>

| Command                        | Purpose                                                                    |
| ------------------------------ | -------------------------------------------------------------------------- |
| `pnpm dev`                     | Web API + Vite UI                                                          |
| `pnpm build`                   | Build UI, MCP bundle and web server                                        |
| `pnpm desktop:build`           | Build the Tauri desktop binary after `pnpm build`                          |
| `pnpm desktop:test`            | Run Rust desktop unit tests                                                |
| `pnpm start:mcp`               | Run the stdio MCP server from `packages/mcp/dist`                          |
| `pnpm start:web`               | Run the web/HTTP MCP server from `packages/web/dist`                       |
| `pnpm db:generate`             | Generate a Drizzle migration                                               |
| `pnpm db:migrate`              | Apply migrations                                                           |
| `pnpm seed:demo`               | Seed the demo campaign when absent                                         |
| `pnpm media:prune`             | Remove old unreferenced media rows/files                                   |
| `pnpm opencode:install`        | Dry-run the OpenCode installer; add `--apply` to write                     |
| `pnpm test`                    | Package tests, root risk suites and installer tests                        |
| `pnpm test:coverage`           | Merged per-file 100% coverage gate                                         |
| `pnpm test:suites`             | Contract, integrity, reliability and budget suites (see `docs/testing.md`) |
| `pnpm test:e2e`                | Self-contained Playwright smoke, journey, visual and accessibility tests   |
| `pnpm lint` / `pnpm typecheck` | Static quality gates                                                       |
| `pnpm check`                   | Format + lint + typecheck + tests + build + bundle budget                  |

</details>

## Project status

RoleplayMCP is an early, working **pre-1.0** release. Campaign memory, atomic turns, factions, media, the Tauri desktop app (the default UI) with its embedded React codex, themes, English/Spanish UI, OpenCode integration and self-contained installers for Linux, macOS and Windows are implemented and tested. It is currently local-first and single-user; multiplayer auth, realtime UI push and bundled import/export are future work. Transcript import via the MCP prompt and `pg_dump` backups work today.

**Next releases (TODO):** automatic setup for more MCP agents (Claude Code, Codex CLI, Cursor, Windsurf), desktop auto-updates/native integrations and code signing/notarization for Windows and macOS packages.

## Contributing

Contributions are welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md), follow the [Code of Conduct](CODE_OF_CONDUCT.md), and report vulnerabilities privately per [SECURITY.md](SECURITY.md). Documentation translations live in [`translations/`](translations/README.md); English is canonical. AI coding agents should read [AGENTS.md](AGENTS.md). This project is licensed under the [MIT License](LICENSE).
