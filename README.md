# RoleplayMCP

**Persistent campaign memory for tabletop-style roleplay with AI agents.**

RoleplayMCP is an MCP server and local web codex that remembers what happens in a
roleplay campaign: characters met, relationships, shared history, factions, world
state, in-world time, stats, skills, items and player inventories. The agent
writes the story; RoleplayMCP is the canon.

[![M8ven Score](https://m8ven.ai/badge/mcp/hazielmagallanes-roleplaymcp-gvfdtz?v=84f94db2701f5a966b1942744b0dbb72)](https://m8ven.ai/mcp/hazielmagallanes-roleplaymcp-gvfdtz?s=readme)

**English** · [Español](translations/es/README.md)

![Campaign overview](docs/assets/overview.png)

## What it does

- **MCP server** with 41 tools over stdio and stateless Streamable HTTP.
- **PostgreSQL** storage (Docker Compose included) for durable, queryable canon.
- **Per-turn commits** via `turn_commit`: one atomic tool call applies stats,
  inventory, skills, relationships, faction changes, world state and time.
- **Curated timeline**: hidden turn log plus visible scene/milestone/session events.
- **Factions** with membership, faction-to-faction relations, influence and
  per-character reputation.
- **Freeform stats and skills** per campaign — D&D, Call of Cthulhu, custom systems.
- **Web codex** built with React: character cards with hero portraits, item and
  skill cards with icons, faction emblems, world sections and a timeline.
- **Theme editor** with presets and accessible custom palettes; agents can set
  the campaign theme too.
- **Agent-assisted images**: NPCs, factions, items and skills can receive art
  through `image_attach`. Remote URL/page fetches require the host in
  `ROLEPLAY_IMAGE_ALLOWED_HOSTS` by default; each campaign can opt out of the
  allowlist in Settings with a confirmation and warning. Private, loopback and
  link-local addresses remain blocked; local imports and user uploads are
  unaffected. PCs keep an interrogation placeholder until the user uploads a
  portrait in the UI.
- **Import from chatbots** through the `import_from_transcript` MCP prompt.
- **OpenCode persistence enforcer** plugin (optional) that nudges the agent to
  commit a dirty roleplay turn.

| Character sheet                                     | Faction detail                             |
| --------------------------------------------------- | ------------------------------------------ |
| ![Character sheet](docs/assets/character-sheet.png) | ![Faction detail](docs/assets/faction.png) |

## Requirements

- Node.js 24+
- pnpm 11 (the repo is pinned via `packageManager`)
- Docker + Docker Compose (for PostgreSQL)
- Optional: OpenCode, or any MCP-capable agent

## Quickstart

```bash
pnpm install
pnpm bootstrap          # starts PostgreSQL on 127.0.0.1:55432 and migrates
pnpm seed:demo          # optional demo campaign
# quit every OpenCode window first; an open TUI restarts the background service
opencode service stop
pnpm opencode:install --apply
pnpm dev                # web API on :4317 + Vite UI on :5173
```

Open <http://127.0.0.1:5173>. For the production-style build served by the API:

```bash
pnpm build
pnpm start:web        # http://127.0.0.1:4317
```

Default configuration works without a `.env`; copy `.env.example` to `.env` to
change ports, storage paths or the default campaign.

## Connect an agent

### OpenCode Roleplay agent

The recommended OpenCode setup installs a dedicated **Roleplay** primary agent
and scopes the MCP server to it. Build, Plan and other agents never see the
roleplay tools or server instructions.

```bash
pnpm opencode:install            # dry run, prints the exact changes
# quit every OpenCode window first; an open TUI restarts the background service
opencode service stop
pnpm opencode:install --apply
```

Stopping the background service alone is not enough while a TUI is open: the
TUI starts it again. The installer names the blocking TUI if you miss one.

The installer builds the MCP, backs up your OpenCode config, adds the local
stdio server, installs the agent and import skill, and adds permission rules that
deny roleplay tools to every other agent. The Roleplay agent reads transcripts
only under `data/imports/**`; other filesystem and network tools ask first. Run
it again to update. The optional persistence plugin is added only with
`--with-plugin` after the base setup works.

Select **Roleplay** in the agent menu and start playing. Roleplay-only use does
not require the web daemon; PostgreSQL is enough. The codex UI still needs
`pnpm dev` or the Docker app.

See [docs/opencode-agent.md](docs/opencode-agent.md) for the permission model,
global-mode caveat and remote HTTP alternative.

### Other MCP clients

Run `pnpm dev` or `pnpm start:web`, then point a Streamable HTTP client at:

```text
http://127.0.0.1:4317/mcp
```

Or use the stdio binary at `packages/mcp/dist/index.js`. See
[`integrations/opencode/`](integrations/opencode/) for config examples, the
persistence enforcer plugin and the transcript-import skill.

## First session

In OpenCode, select the **Roleplay** agent, then:

1. Use the MCP prompt `/roleplay:new_campaign` (or ask the agent to create a campaign).
2. Use `/roleplay:start_session` to load context and recap.
3. Play. The agent calls `turn_commit` after each turn where state changes and
   `event_record` at scene boundaries.
4. Use `/roleplay:end_session` to update the rolling story and open threads.

The server instructions tell the agent to update the DB whenever fiction
changes; the OpenCode plugin adds an extra nudge. It is still agent-driven — the
server cannot observe the chat by itself. Switch to **Build** for coding work.

## Scripts

| Command                        | Purpose                                                            |
| ------------------------------ | ------------------------------------------------------------------ |
| `pnpm dev`                     | Web API + Vite UI                                                  |
| `pnpm build`                   | Build UI, MCP bundle and web server                                |
| `pnpm start:mcp`               | Run stdio MCP from `packages/mcp/dist`                             |
| `pnpm start:web`               | Run web/HTTP MCP from `packages/web/dist`                          |
| `pnpm db:generate`             | Generate a Drizzle migration                                       |
| `pnpm db:migrate`              | Apply migrations                                                   |
| `pnpm seed:demo`               | Seed the demo campaign if the demo slug is not present             |
| `pnpm media:prune`             | Remove old unreferenced media rows/files                           |
| `pnpm opencode:install`        | Dry-run the Roleplay agent installer; add `--apply` to write       |
| `pnpm test`                    | Package tests, root risk suites and OpenCode installer tests       |
| `pnpm test:suites`             | Contract, integrity, reliability and budget suites (see testing)   |
| `pnpm test:e2e`                | Playwright smoke tests (needs the demo campaign and a running API) |
| `pnpm lint` / `pnpm typecheck` | Quality gates                                                      |
| `pnpm check`                   | format + lint + typecheck + test + build                           |

## Architecture

```text
opencode / MCP clients                    browser
   │ stdio          │ HTTP /mcp              │
   ▼                ▼                        ▼
roleplay-mcp     roleplay-web ───────────────┘
                     ├── /api (+ OpenAPI/Scalar)
                     ├── /media
                     └── React SPA
   └────────┬────────┘
            ▼
      @roleplay/core
      ├── Drizzle → PostgreSQL
      └── media store → data/media
```

- `packages/contracts` — zod schemas and shared types.
- `packages/core` — database, services, resolvers, media pipeline.
- `packages/mcp` — MCP tools, prompts and server instructions.
- `packages/web` — Hono API, OpenAPI, media routes, HTTP MCP, static UI.
- `packages/ui` — React 19 + Vite + Tailwind campaign codex.

More: [`docs/architecture.md`](docs/architecture.md).

## Documentation

- [Architecture](docs/architecture.md)
- [MCP tools](docs/mcp-tools.md)
- [Importing campaigns](docs/importing.md)
- [Theming](docs/theming.md)
- [HTTP API](docs/api.md)
- [Operations](docs/operations.md)
- [OpenCode Roleplay agent](docs/opencode-agent.md)
- [OpenCode plugin](docs/opencode-plugin.md)
- [ADRs](docs/adr/)
- [Changelog](CHANGELOG.md)
- [Contributing](CONTRIBUTING.md)
- [Code of Conduct](CODE_OF_CONDUCT.md)
- [Security](SECURITY.md)
- [Translations](translations/README.md)
- [Agent instructions](AGENTS.md)
- API spec: `/api/openapi.json` · interactive docs: `/api/docs`

## Security

- Binds to `127.0.0.1` by default. Do not expose it publicly without a reverse
  proxy and authentication; multiplayer auth is not implemented yet.
- `ROLEPLAY_API_TOKEN` protects `/mcp`, API reads and media. It is optional on
  loopback and required for a specific non-loopback `ROLEPLAY_WEB_HOST`. A
  wildcard bind without a token must explicitly opt in with
  `ROLEPLAY_ALLOW_INSECURE_WILDCARD=true`; Compose does this because it publishes
  the port on `127.0.0.1`. A direct `docker run -p` without a token is refused.
  The browser exchanges the token for an HttpOnly session cookie; JavaScript
  never stores the token, although the server-set cookie carries it. Agents use
  a Bearer header. Hosts and mutation origins are allowlisted, so a reverse
  proxy can be configured with `ROLEPLAY_ALLOWED_HOSTS` and normalized exact
  `ROLEPLAY_ALLOWED_ORIGINS`.
- `ROLEPLAY_TRUST_PROXY` is opt-in and only trusts `X-Forwarded-For` when the
  deployment actually runs behind a trusted proxy.
- Image downloads are HTTPS-only with DNS pinning, private-address blocking, size
  limits and `sharp` re-encoding. Uploads are re-encoded; SVG/PDF are rejected.
- Media storage is capped globally at 512 MB. `turn_commit` deduplicates retries
  in the same session and identical payloads within a five-minute window; pass
  `clientTurnId` for longer-lived or stateless HTTP retries.
- Campaign prose is not logged; database errors are sanitized before logging and
  request logs use route patterns.
- Report vulnerabilities privately per [SECURITY.md](SECURITY.md); do not open a
  public issue for an unfixed vulnerability.

## Contributing

Contributions are welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md), follow the
[Code of Conduct](CODE_OF_CONDUCT.md), and report vulnerabilities privately per
[SECURITY.md](SECURITY.md). Documentation translations live in
[`translations/`](translations/README.md); English is canonical. AI coding
agents should read [AGENTS.md](AGENTS.md).

## License

MIT © 2026 Haziel Magallanes. See [LICENSE](LICENSE).

## Status

This is an early, working build: core campaign memory, MCP tools, factions,
media, web codex, i18n and theming are implemented. The import prompt and
OpenCode plugin are included. Multiplayer auth, realtime UI push and bundled
import/export are future work.
