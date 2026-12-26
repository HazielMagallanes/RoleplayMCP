# HTTP API

The web process exposes a JSON API for the codex plus media and MCP endpoints.
The generated OpenAPI 3.1 document is the source of truth and documents the
standard `400`/`401`/`403`/`404`/`413`/`415`/`429`/`500`/`503` responses:

- `/api/openapi.json`
- `/api/docs` (Scalar UI, served with a local pinned bundle at `/api/docs/scalar.js`)

## Reads

| Endpoint                                             | Returns                                                                           |
| ---------------------------------------------------- | --------------------------------------------------------------------------------- |
| `GET /api/health`                                    | DB health                                                                         |
| `GET /api/campaigns`                                 | campaign summaries                                                                |
| `GET /api/campaigns/:campaign`                       | overview: campaign, section preview, PC summaries, key NPCs, factions, events     |
| `GET /api/campaigns/:campaign/meta`                  | campaign shell: name, slug, theme, world date and image policy                    |
| `GET /api/campaigns/:campaign/characters`            | compact character page (`role`, `status`, `q`, `limit`, `cursor`)                 |
| `GET /api/campaigns/:campaign/characters/:character` | full character sheet (name or id)                                                 |
| `GET /api/campaigns/:campaign/items`                 | item catalog with holders (`q`, `type`, `rarity`, `limit`, `cursor`)              |
| `GET /api/campaigns/:campaign/skills`                | skill catalog with holders/mastery (`limit`, `cursor`)                            |
| `GET /api/campaigns/:campaign/factions`              | faction summaries (`q`, `status`, `limit`, `cursor`)                              |
| `GET /api/campaigns/:campaign/factions/:faction`     | faction sheet + related events                                                    |
| `GET /api/campaigns/:campaign/events`                | timeline (`character`, `faction`, `kind`, `q`, `includeTurns`, `limit`, `cursor`) |
| `GET /api/campaigns/:campaign/world`                 | world sections                                                                    |

Most lists use cursor pagination and cap `limit` at 200; campaign and world
collections are bounded separately. A malformed cursor is a `400 BAD_REQUEST`
(`Invalid cursor.`), not a silent reset to page one. Faction, item, skill,
character, event and relationship lists have the shape `{ items, nextCursor }`
(or `{ relationships, nextCursor }` for MCP). Detail sheets and the overview cap
large child collections and include an additive `truncated: string[]` naming the
capped collections when applicable. Event pages may also report `truncated`
when long details were previewed. Context, event, item, skill and overview read
models preview long prose; detail and update responses keep the full text.
`GET /api/campaigns/:campaign/meta` returns
a shell without the long description/story fields; the overview returns
character summaries plus a short world-section preview.

Character stat `value`, `maxValue` and `minValue` fields, and stat definition
bounds, are signed 64-bit integers serialized as decimal strings so large
values do not lose JavaScript precision. Stat writes through MCP accept safe
integer numbers or decimal strings; responses always use canonical strings.

## Writes (UI scope)

| Endpoint                                                     | Purpose                                                             |
| ------------------------------------------------------------ | ------------------------------------------------------------------- |
| `PATCH /api/campaigns/:campaign/theme`                       | validate and save a palette                                         |
| `PATCH /api/campaigns/:campaign/settings`                    | update automatic art and image-host allowlist settings              |
| `POST /api/images`                                           | multipart image upload (`campaign`, `entityType`, `entity`, `file`) |
| `DELETE /api/campaigns/:campaign/images/:entityType/:entity` | remove an image (including PC portraits)                            |

Image uploads are allowed for PCs; agent-side `image_attach` is not. Uploads are
re-encoded to WebP, max 20 MB, and media storage is capped globally at 512 MB.
A quota-rejected upload removes its variant files before returning. SVG and PDF
inputs are rejected. Campaign and entity references are capped at 200 characters;
session tokens are capped at 1,024 characters, and a configured
`ROLEPLAY_API_TOKEN` must be at least 32 characters.

Agent-origin remote images must match the campaign's `imageAllowedHosts` or
`ROLEPLAY_IMAGE_ALLOWED_HOSTS` (the union of both lists); empty lists deny remote
URL/page fetches while local `imagePath` imports and UI uploads continue to work.
Host entries accept exact hostnames or `*.example.com` wildcards, are trimmed,
lowercased and deduplicated, and are capped at 50 entries of up to 253 characters
each. The user can set `imageAllowedHosts` and `allowAnyImageHost` per campaign
through `PATCH /api/campaigns/:campaign/settings`; enabling
`allowAnyImageHost` bypasses only the hostname allowlist, while private, loopback
and link-local addresses remain blocked. All three image settings
(`autoImagesEnabled`, `allowAnyImageHost` and `imageAllowedHosts`) are user-only
and never changed by the agent-facing `campaign_update` tool. The settings PATCH
is a partial update: provide at least one field and omitted fields are preserved.
Enabling `allowAnyImageHost` is logged as a warning and the UI requires
confirmation; changing `imageAllowedHosts` logs only the host count, not the
hostnames.

Partial updates accept `null` to clear long-text fields (campaign premise,
description and story, character bio sections and relationship notes). Omitting
a field leaves it unchanged.

## Desktop campaign chat

These routes are registered only when the Node API runs in desktop mode with
the chat backend (`ROLEPLAY_DESKTOP=1`). Browser/web hosting returns `404` and
keeps the UI read-only. They inherit the same `/api/*` auth/session, mutation
origin, rate-limit and JSON body-limit middleware as the rest of the API.

| Endpoint                                                       | Request / response                                                                                                                                                             |
| -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `GET /api/campaigns/:campaign/chat`                            | State snapshot: `{ session, messages, permissions, forms, running, truncated? }`; `session` is `null` for an unlinked campaign                                                 |
| `GET /api/campaigns/:campaign/chat/sessions`                   | Recent non-archived root OpenCode sessions (`q`, `limit` 1–50 default 20, `cursor`) → `{ sessions, nextCursor }` with link/running state                                       |
| `POST /api/campaigns/:campaign/chat/session`                   | `{ "mode": "existing", "sessionId": "…" }` or `{ "mode": "new" }` → state snapshot; linking an existing session does not modify it                                             |
| `POST /api/campaigns/:campaign/chat/messages`                  | `{ "text": "…" }` (1–50,000 chars) → `{ accepted: true, messageId, createdAt }`; `409 CONFLICT` if the agent is already replying or unlinked                                   |
| `POST /api/campaigns/:campaign/chat/interrupt`                 | — → `{ interrupted: boolean }`                                                                                                                                                 |
| `POST /api/campaigns/:campaign/chat/permissions/:permissionId` | `{ "decision": "once" \| "always" \| "reject" }` → `{ ok: true }`                                                                                                              |
| `POST /api/campaigns/:campaign/chat/forms/:formId`             | `{ "answer": { [fieldKey]: string \| number \| boolean \| string[] } }` → `{ ok: true }`                                                                                       |
| `POST /api/campaigns/:campaign/chat/forms/:formId/cancel`      | `{ "message"?: "…" }` → `{ ok: true }`                                                                                                                                         |
| `GET /api/campaigns/:campaign/chat/events`                     | `text/event-stream` of JSON `ChatEvent` frames: `status`, `text`, `tool`, `permission`, `permission_replied`, `form`, `form_settled`; unlinked campaigns return `409 CONFLICT` |

The sidecar lazily starts a loopback `opencode serve` process with a random
per-launch password and uses the installed OpenCode configuration/agent
credentials. Chat sessions are campaign-scoped and persisted 1:1 in
`campaign_chat_sessions` (`opencode_session_id` unique). Unmapped campaigns
choose an existing local session to track or explicitly start a new dedicated
chat; adopting an existing session only saves the mapping and never changes its
title, metadata or transcript. A linked chat can switch sessions with
confirmation and leaves the previous session untouched. New dedicated sessions
receive a `resume: false` campaign-scope message, and a mapped session missing
from OpenCode (`404`) is recreated. OpenCode unavailability/authentication
failures return a sanitized `503 SERVICE_UNAVAILABLE`; unlinked chat actions
and streams return `409 CONFLICT`. Streams are live-only: reload the snapshot
after reconnecting or when execution ends.

## Media

`GET /media/:mediaId/:variant` (`full`, `card`, `thumb`) serves immutable WebP
variants with ETag caching. When a token is configured the cache is `private`;
without a token it is `public`. The upload/delete/media routes are included in
the generated OpenAPI document.

## Desktop API mode

The Tauri desktop app starts the API with `ROLEPLAY_DESKTOP=1` on
`127.0.0.1` with an ephemeral port and `serveUi` disabled. In this mode the API
serves no static UI, adds CORS/preflight responses only for exact Tauri origins
(`tauri://localhost`, `http://tauri.localhost`, `https://tauri.localhost`) and
accepts those origins for mutation checks. `/media/*` responses relax
`Cross-Origin-Resource-Policy` to `cross-origin` only in desktop mode so the
embedded Tauri UI can render images served from the loopback sidecar. Ordinary
web hosting keeps `same-origin`, serves the UI and docs, and retains its other
strict-origin behavior; see [web-hosting.md](web-hosting.md).

## MCP

`POST /mcp` is a stateless Streamable HTTP endpoint. `GET`/`DELETE` return 405 in
stateless mode. If `ROLEPLAY_API_TOKEN` is set, send
`Authorization: Bearer <token>`.

When a token is configured, all `/api/*` reads and `/media/*` also require it.
The browser obtains an HttpOnly session cookie via `POST /api/session` with
`{ "token": "..." }`; JavaScript never stores the token, although the server-set
HttpOnly cookie carries it. `GET /api/session` reports
`{ tokenRequired, authenticated }` so the codex can show an unlock gate without
exposing the token. Agents should use the bearer header. `/api/health`,
`/api/session`, `/api/docs`, `/api/docs/scalar.js` and `/api/openapi.json` are
public. Failed token comparisons share a 10/minute per-client budget across all
token-bearing routes; the 11th failure in a window returns `429 RATE_LIMITED`
with `Retry-After`. A correct token always succeeds and resets the budget.

## Errors

```json
{
  "error": {
    "code": "AMBIGUOUS",
    "message": "More than one character matches \"Mira\".",
    "requestId": "…",
    "candidates": [{ "id": "...", "name": "Mira Voss" }]
  }
}
```

Codes: `BAD_REQUEST`, `NOT_FOUND`, `AMBIGUOUS`, `CONFLICT`, `FORBIDDEN`,
`UNSUPPORTED_MEDIA_TYPE`, `UNAUTHORIZED`, `RATE_LIMITED`, `PAYLOAD_TOO_LARGE`,
`METHOD_NOT_ALLOWED`, `SERVICE_UNAVAILABLE`, `INTERNAL`.

JSON bodies are capped at 2 MB; multipart image requests are capped at 25 MB and
the decoded image at 20 MB. Exceeding a body limit returns `413` with
`PAYLOAD_TOO_LARGE`. A write route with the wrong `Content-Type` returns `415`
with `UNSUPPORTED_MEDIA_TYPE`. API responses are `Cache-Control: no-store`;
SPA HTML is `no-cache`; only real hashed assets under `/assets/` are immutable.
Missing assets return `404`, never the SPA HTML.
