# Architecture

RoleplayMCP has one source of truth (PostgreSQL) and three access paths: stdio
MCP for local agents, Streamable HTTP MCP for remote/other agents, and the web
codex for humans.

## Containers

```mermaid
flowchart LR
  Agent["OpenCode / MCP client"]
  Browser["Browser"]
  MCP["roleplay-mcp<br/>stdio process"]
  Web["roleplay-web<br/>Hono daemon"]
  Core["@roleplay/core"]
  PG[("PostgreSQL")]
  Media[("data/media")]

  Agent -->|stdio JSON-RPC| MCP
  Agent -->|POST /mcp| Web
  Browser -->|/api, /media, SPA| Web
  MCP --> Core
  Web --> Core
  Core --> PG
  Core --> Media
```

- The stdio process is spawned per OpenCode session; each process has a small
  Postgres pool.
- `roleplay-web` owns the REST API, OpenAPI document, media routes and a
  stateless MCP endpoint. Stateless transports are created per POST request.
- `@roleplay/core` owns schema access, domain rules, name/id resolution, media
  processing and the atomic turn transaction.
- The UI is a static React build served by `roleplay-web`; in development Vite
  proxies `/api` and `/media`. The campaign layout loads a lightweight
  `/api/campaigns/:campaign/meta` shell; the overview page fetches a separate
  card-oriented read model with character summaries and a section preview.
- Mutating transactions that apply deltas lock the campaign row for the duration
  of the transaction, so concurrent turns and domain tools cannot lose each
  other's changes. Reads stay concurrent; see ADR 0012.

### Desktop campaign chat

The Tauri desktop app adds a campaign-scoped **Chat** page. The embedded UI talks
only to the loopback Node sidecar; the sidecar lazily starts a private
`opencode serve` process and proxies narrow campaign-chat routes to it. The
OpenCode process URL/password never leave the sidecar.

```mermaid
sequenceDiagram
  participant UI as React ChatPage
  participant API as Node desktop sidecar
  participant DB as PostgreSQL
  participant OC as opencode serve (loopback)

  UI->>API: GET /api/campaigns/:campaign/chat
  API->>DB: read campaign_chat_sessions mapping
  alt unlinked campaign
    API-->>UI: state snapshot with session: null
    UI->>API: GET .../chat/sessions?q=&cursor=
    API->>OC: GET /api/session (root, non-archived)
    API-->>UI: candidate sessions with running/link status
    UI->>API: POST .../chat/session { mode: "existing" | "new" }
    API->>DB: save mapping (existing sessions are not modified)
  end
  API->>OC: GET /api/session/:id (create + bind scope only for mode: new)
  API-->>UI: state snapshot (session, messages, asks, running)
  UI->>API: GET .../chat/events (SSE)
  API->>OC: GET /api/event (Basic auth, private password)
  OC-->>API: text/tool/permission/form/execution events
  API-->>UI: mapped campaign-scoped ChatEvent frames
  UI->>API: POST .../messages | .../interrupt | asks replies
```

- One permanent OpenCode session maps to each campaign through
  `campaign_chat_sessions` (`0016` makes the OpenCode session id unique). An
  unmapped campaign opens a chooser to track an existing local OpenCode session
  without modifying it, or explicitly start a new dedicated chat. A linked chat
  can switch sessions with confirmation; the old session stays untouched. A
  deleted mapped session is recreated on next use, and the mapping cascades
  when the campaign is deleted.
- The OpenCode CLI must be installed and signed in locally. `ROLEPLAY_OPENCODE_BIN`
  can override binary discovery; availability/auth failures surface as sanitized
  `503` responses.
- Chat requires the desktop runtime: browser/web hosting hides the page and does
  not register chat routes. See ADRs 0039 and 0040.

## Packages

| Package               | Responsibility                                                             |
| --------------------- | -------------------------------------------------------------------------- |
| `@roleplay/contracts` | zod inputs/outputs, theme schema, shared DTO types                         |
| `@roleplay/core`      | Drizzle schema/migrations, services, resolvers, media pipeline, logging    |
| `@roleplay/mcp`       | MCP tool registration, server instructions, prompts, stdio entry           |
| `@roleplay/web`       | Hono app, OpenAPI, REST, uploads, HTTP MCP, desktop chat proxy, static SPA |
| `@roleplay/ui`        | React codex, i18n, theme editor, cards, campaign chat                      |

## Persistence model

`turn_commit` is the standard play-time save point. It runs a single Postgres
transaction that:

1. records an `events` row with `kind = 'turn'` and a session reference;
2. attaches participants and factions;
3. applies typed changes (stats, inventory, skills, relationships, faction
   reputation/influence, character status, world sections, time);
4. updates `campaigns.last_played_at`.

If any change fails, the transaction rolls back, including the event. Curated
scenes/milestones use `event_record`; the UI hides turns by default and exposes
them through a toggle.

The server cannot observe conversation turns. It relies on the MCP server
instructions and the optional OpenCode enforcer plugin to make the agent call
`turn_commit`. No state is fabricated server-side.

## Data model

```mermaid
erDiagram
  CAMPAIGNS ||--o{ WORLD_SECTIONS : has
  CAMPAIGNS ||--o{ CHARACTERS : has
  CAMPAIGNS ||--o{ FACTIONS : has
  CAMPAIGNS ||--o{ EVENTS : has
  CAMPAIGNS ||--o{ STAT_DEFINITIONS : defines
  CAMPAIGNS ||--o{ SKILLS : defines
  CAMPAIGNS ||--o{ ITEMS : defines

  CHARACTERS ||--o{ CHARACTER_STATS : has
  STAT_DEFINITIONS ||--o{ CHARACTER_STATS : values
  CHARACTERS ||--o{ CHARACTER_SKILLS : has
  SKILLS ||--o{ CHARACTER_SKILLS : learned
  CHARACTERS ||--o{ INVENTORY : carries
  ITEMS ||--o{ INVENTORY : stacked

  CHARACTERS ||--o{ RELATIONSHIPS : from
  CHARACTERS ||--o{ RELATIONSHIPS : to
  CHARACTERS ||--o{ FACTION_MEMBERS : joins
  FACTIONS ||--o{ FACTION_MEMBERS : has
  FACTIONS ||--o{ FACTION_RELATIONS : from
  FACTIONS ||--o{ FACTION_RELATIONS : to
  FACTIONS ||--o{ FACTION_REPUTATION : toward
  CHARACTERS ||--o{ FACTION_REPUTATION : receives

  EVENTS ||--o{ EVENT_PARTICIPANTS : includes
  CHARACTERS ||--o{ EVENT_PARTICIPANTS : attends
  EVENTS ||--o{ EVENT_FACTIONS : involves
  FACTIONS ||--o{ EVENT_FACTIONS : involved

  MEDIA ||--o{ CHARACTERS : portrait
  MEDIA ||--o{ FACTIONS : emblem
  MEDIA ||--o{ ITEMS : icon
  MEDIA ||--o{ SKILLS : icon
```

Key choices:

- **Campaign scoping everywhere.** Top-level campaign-owned tables carry
  `campaign_id`; join tables inherit scope through their parents, and Postgres
  triggers reject cross-campaign references that bypass the services.
- **UUIDv7 primary keys** for time-sortable, non-enumerable IDs.
- **Freeform stats.** `stat_definitions` is campaign-owned; `character_stats`
  stores values and optional per-character max (HP/Mana bars) as signed 64-bit
  `bigint` values serialized as decimal strings at API/MCP boundaries.
- **Skills and items are catalogs**, joined to characters; mastery lives on the
  join row, inventory quantity/equipped state on its own row.
- **Relationships are directed**; faction relations and reputation are separate
  graphs.
- **Media is content-addressed by SHA-256 and kind**; `media` stores provenance
  and variant paths, and the storage quota counts every variant globally.
- **Events are the single timeline.** `event_participants` and `event_factions`
  make shared history and "what happened with this character/faction" queryable.
- **Turn events** carry the applied `changes` JSON for auditability.

## Media pipeline

1. Agent attaches a direct image URL, a page URL (Open Graph fallback), or a file
   inside `ROLEPLAY_IMPORT_DIR`; the UI uploads multipart.
2. Downloader enforces HTTPS, public DNS/IPs, redirect limits, timeouts and a
   20 MB cap. Agent-origin remote URLs must match
   the union of `ROLEPLAY_IMAGE_ALLOWED_HOSTS` and the campaign's
   `imageAllowedHosts` (empty lists deny remote fetches) unless the campaign has
   `allowAnyImageHost` enabled; private, loopback and link-local addresses stay
   blocked. Page Open Graph extraction is a bounded linear tag scan, never a
   whole-document regex.
3. `sharp` decodes with pixel limits, strips metadata, auto-rotates and creates
   WebP variants:
   - portraits: full / 600×800 card / 240×320 thumb;
   - emblems and icons: 1024 / 512 / 128 squares, preserving alpha.
4. The original is hashed (SHA-256) per media kind; identical inputs of the same
   kind reuse the media row.
5. The entity points at `media.id`; old unreferenced media is pruned.
6. UI URLs are `/media/:id/:variant` with immutable cache headers.
7. `pnpm media:prune` takes the media-reference lock, skips recent rows and
   unknown directories for one hour, and removes old rows with missing variants.
   Directory deletion is serialized per content key and re-checked after the
   database transaction, so concurrent uploads of the same content are safe.
   Uploads re-check the row under the reference lock before attaching it and
   return a retryable conflict if prune won the race; prune reports rows, not
   rows plus directories. A quota-rejected upload removes its own variants
   while holding the content key lock, so rejected attempts do not grow the
   media directory.

PCs are deliberately excluded from agent attachment; the UI upload endpoint is
the only path for their portraits. `characters.agent_images_blocked` is set for
PCs, backfilled for existing PCs and sticky across role changes, so an agent
cannot reclassify a PC to attach or delete its portrait. Missing portraits
render the interrogation placeholder, missing NPC art renders a mystery
portrait.

## UI

React 19 + Vite + Tailwind 4. TanStack Query handles server state and refetches on
focus. `CampaignLayout` loads the overview and applies the campaign palette as CSS
variables. All labels go through i18next (EN/ES); campaign content is not
translated. The theme editor and MCP `campaign_set_theme` share the same contrast
rules. The desktop-only Chat page streams assistant text and tool activity,
renders permission approvals and OpenCode question forms, and reloads a state
snapshot after reconnecting. While awaiting a reply it also polls snapshots so a
missed or buffered SSE event cannot leave the conversation stale; browser
hosting keeps chat disabled.

## Testing

Fast unit, component and domain tests live with their package. Cross-cutting
risk suites live under the repository `tests/` directory and use public package
exports, HTTP, SQL and the filesystem. A shared PostgreSQL template and
worker-scoped databases let those suites run in parallel. Suite ownership,
isolation rules and the critical-behavior map are in
[`docs/testing.md`](testing.md). `pnpm test:coverage` merges every package,
installer and root suite into one report and enforces scope gates in
`scripts/testing/coverage.ts`.

## Desktop app

The default end-user app is a Tauri 2 desktop shell (`packages/desktop`) that
embeds the built React UI as its own assets. At startup Rust resolves the
bundled runtime (Node, API entry, migrations and per-user data directory),
reserves an ephemeral loopback port and spawns the Node API sidecar in desktop
mode (`ROLEPLAY_DESKTOP=1`, `ROLEPLAY_WEB_HOST=127.0.0.1`,
`ROLEPLAY_WEB_PORT=<port>`). The UI renders immediately from Tauri assets while
the sidecar starts PostgreSQL/migrations; session discovery retries briefly
until the loopback API is ready. The API base URL is injected into the webview
before application code and media URLs are resolved against it.

Desktop API mode disables static UI hosting and allows exact Tauri webview
origins for CORS/preflight and mutation-origin checks; `/media/*` responses use
`Cross-Origin-Resource-Policy: cross-origin` so the embedded UI can render
images from the loopback API, while web hosting keeps `same-origin` for media.
The web package still serves the shared UI/API/docs for explicit
`roleplaymcp web` hosting. Tauri navigation is restricted to app URLs,
external HTTP(S) links open in the system browser, no Tauri
IPC/filesystem/shell permissions are exposed, and closing the window gracefully
stops the sidecar while PostgreSQL remains available to OpenCode. See ADR 0037
for details.

## OpenAPI

`roleplay-web` uses `@hono/zod-openapi`; the spec is served at
`/api/openapi.json`, Scalar at `/api/docs` with a pinned local bundle served
from `/api/docs/scalar.js` and a per-response nonce. Read collections use cursor
pagination, detail sheets cap large child collections, and context/list read
models preview long prose so one response cannot grow without bound. The spec documents
image upload/delete, media serving, session state, auth schemes and the standard
error envelope, including `401`/`403`/`413`/`415`/`429` responses. MCP remains
outside the JSON API.
