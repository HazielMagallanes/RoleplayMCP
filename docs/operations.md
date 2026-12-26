# Operations

## Packaged app (no Docker)

End users install RoleplayMCP as a self-contained per-user bundle with a Tauri
desktop app, its own Node.js runtime and native PostgreSQL binaries, automatic
OpenCode setup and embedded desktop UI. It needs no Docker, Docker Compose, WSL,
admin rights or system services; see [install.md](install.md) for download,
update, uninstall, backup and security notes. Browser hosting is an explicit
advanced mode documented in [web-hosting.md](web-hosting.md); the development,
testing and Docker Compose workflows in this document remain the contributor
path.

Release bundles are built on native runners from a tag with
`pnpm build`, `cargo build --release --manifest-path packages/desktop/src-tauri/Cargo.toml`
and `pnpm exec tsx scripts/testing/package-release.ts --target=<target>`
(see `.github/workflows/release.yml`); they publish checksummed stable assets
for Linux x64/arm64, macOS x64/arm64 and Windows x64, including the desktop app
and bundled Node/PostgreSQL runtime. On Linux the Tauri webview uses the system
WebKitGTK 4.1 runtime; Windows uses WebView2 and macOS uses WKWebView.

Desktop sidecar details:

- The Tauri app loads the built UI from embedded assets (no browser/server UI
  fetch) and starts the bundled Node API server with `ROLEPLAY_DESKTOP=1`,
  `ROLEPLAY_WEB_HOST=127.0.0.1` and a per-launch ephemeral port.
- Desktop API mode disables static UI serving and accepts only exact Tauri
  origins (`tauri://localhost`, `http://tauri.localhost`,
  `https://tauri.localhost`) for CORS/preflight and mutation-origin checks.
  `/media/*` responses use `Cross-Origin-Resource-Policy: cross-origin` only in
  desktop mode so embedded images load from the loopback sidecar; web hosting
  keeps `same-origin`.
- The desktop sidecar strips `ROLEPLAY_API_TOKEN` and
  `ROLEPLAY_OPEN_BROWSER`; token-based auth remains for explicit web hosting.
- Desktop campaign chat lazily starts the locally installed OpenCode CLI
  (`opencode serve` on loopback with a random per-launch password) and stops it
  when the sidecar shuts down. It reuses the user's OpenCode configuration,
  agent and provider authentication; RoleplayMCP stores no provider keys. For
  campaigns already in progress, Chat offers a searchable chooser of existing
  local OpenCode sessions; linking only updates the campaign mapping and never
  edits the session itself. Chat requires `opencode` on `PATH` (or
  `ROLEPLAY_OPENCODE_BIN`); if the CLI is missing or not signed in, chat routes
  return a sanitized `503` and the UI explains the unavailable state. Browser
  hosting has no chat routes.
- Closing the app terminates the Node sidecar gracefully while leaving the
  per-user PostgreSQL process available for OpenCode; `roleplaymcp stop` stops
  the database. Startup/backend logs go to `<data-dir>/desktop.log`.
- For desktop builds, `pnpm build` must run before the Tauri compile because the
  UI is embedded at compile time; full CI/release builds are native per target.

## Configuration

Copy `.env.example` to `.env` and adjust:

| Variable                           | Default                                                   | Purpose                                                                                                                                                                                                                           |
| ---------------------------------- | --------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `DATABASE_URL`                     | `postgresql://roleplay:roleplay@127.0.0.1:55432/roleplay` | PostgreSQL connection                                                                                                                                                                                                             |
| `ROLEPLAY_MEDIA_DIR`               | `./data/media`                                            | processed image variants                                                                                                                                                                                                          |
| `ROLEPLAY_IMPORT_DIR`              | `./data/imports`                                          | allowed local path for agent image import                                                                                                                                                                                         |
| `ROLEPLAY_DEFAULT_CAMPAIGN`        | —                                                         | campaign slug for single-campaign agents                                                                                                                                                                                          |
| `ROLEPLAY_WEB_HOST`                | `127.0.0.1`                                               | HTTP bind address                                                                                                                                                                                                                 |
| `ROLEPLAY_WEB_PORT`                | `4317`                                                    | HTTP port                                                                                                                                                                                                                         |
| `ROLEPLAY_API_TOKEN`               | —                                                         | optional on loopback; required for specific non-loopback hosts; minimum 32 chars                                                                                                                                                  |
| `ROLEPLAY_ALLOW_INSECURE_WILDCARD` | `false`                                                   | allow an unauthenticated wildcard bind (Compose sets it)                                                                                                                                                                          |
| `ROLEPLAY_ALLOWED_HOSTS`           | —                                                         | extra proxy Host names, comma separated                                                                                                                                                                                           |
| `ROLEPLAY_ALLOWED_ORIGINS`         | —                                                         | exact mutation origins, comma separated                                                                                                                                                                                           |
| `ROLEPLAY_IMAGE_ALLOWED_HOSTS`     | —                                                         | deployment-wide default agent remote-image host allowlist (`cdn.example.com,*.example.org`), combined with each campaign's `imageAllowedHosts`; empty denies remote fetches unless the campaign opts out with `allowAnyImageHost` |
| `ROLEPLAY_OPENCODE_BIN`            | discovered `opencode` on `PATH` / common paths            | optional override for the local OpenCode CLI used by desktop campaign chat                                                                                                                                                        |
| `ROLEPLAY_TRUST_PROXY`             | `false`                                                   | trust `X-Forwarded-For` from a reverse proxy                                                                                                                                                                                      |
| `ROLEPLAY_TRUST_PROXY_HOPS`        | `1`                                                       | number of trusted proxies that append `X-Forwarded-For`                                                                                                                                                                           |
| `LOG_LEVEL`                        | `info`                                                    | pino level                                                                                                                                                                                                                        |

The default port is `55432` to avoid conflicting with an existing local Postgres
on `5432`.

## Local run

```bash
pnpm install
pnpm bootstrap       # compose db + migrations
pnpm seed:demo       # optional
pnpm dev             # API + Vite
```

Production-style / desktop development:

```bash
pnpm build
pnpm desktop:build   # cargo release build of the Tauri app (requires UI built)
pnpm desktop:test    # Rust unit tests
pnpm start:web       # explicit web mode: API + static UI + HTTP MCP
pnpm start:mcp       # stdio MCP (spawned by the agent)
```

## Migrations

```bash
pnpm db:generate     # after a schema change
pnpm db:migrate
```

Host-run web and MCP processes do not auto-migrate; a stale schema fails with an
actionable database error. The Docker entrypoint applies migrations under an
advisory lock before starting the web process. Application connections use a
30-second statement timeout and a 5-second lock timeout; a busy database returns
`503 SERVICE_UNAVAILABLE` and the client should retry.

## Backup and restore

Database:

```bash
docker exec roleplaymcp-db pg_dump -U roleplay -d roleplay -Fc > roleplay.dump
docker exec -i roleplaymcp-db pg_restore -U roleplay -d roleplay --clean --if-exists < roleplay.dump
```

Media: back up `data/media` (or the configured media directory) alongside the
database. The quota counts all variants and all campaigns; duplicate hashes are
shared only within the same media kind. For a deployment, use object storage behind the `MediaStore` interface
(S3 adapter is future work). If entities are deleted directly in SQL, remove
their unreferenced image rows/files with `pnpm media:prune`. Prune takes the
media-reference lock, skips rows and unknown directories younger than one hour,
and removes old rows whose variants disappeared. Directory removal re-checks the
`media` table under a per-storage-key advisory lock, so a concurrent upload of
the same content is not deleted. It is safe to run while the server accepts
uploads; recent in-flight rows are left for a later run, and the reported count
is one per removed media row (not one per row plus directory). Remote image downloads
have a 20-second total deadline covering DNS, redirects and transfer; slow-drip
hosts are aborted instead of holding a tool call. The web process stops accepting
connections, closes idle keep-alives and waits for the HTTP server before closing
the database on SIGINT/SIGTERM.

## Docker

Web hosting is explicit; the default packaged experience is the desktop app.
`docker-compose.yml` runs PostgreSQL by default. The optional app profile builds
a production-only runtime (dev dependencies and source are not shipped), applies
migrations under a Postgres advisory lock, exposes a container healthcheck and
persists media through bind mounts:

```bash
docker compose --profile app up -d --build
docker compose --profile app logs -f app
```

The app binds to `0.0.0.0` inside the container but Compose publishes the port
on `127.0.0.1:4317` and sets `ROLEPLAY_ALLOW_INSECURE_WILDCARD=true`. A direct
`docker run -p 4317:4317` without a token is refused; pass a token or opt in
explicitly only for a loopback-published port. Keep it behind a private network
or reverse proxy for any non-local use. The stdio MCP process still runs on the
host and points at the same `DATABASE_URL` and media directory.

## Security

- **Localhost by default.** Do not expose the app publicly: multiplayer auth and
  campaign membership are not implemented. If you put it behind a reverse proxy,
  use TLS and a real auth layer in addition to `ROLEPLAY_API_TOKEN`.
- Report vulnerabilities privately per [SECURITY.md](../SECURITY.md); never open
  a public issue for an unfixed vulnerability.
- Set `ROLEPLAY_API_TOKEN` when crossing a machine boundary. When it is set,
  API, media and `/mcp` requests require it; agents send
  `Authorization: Bearer <token>`, and the codex exchanges the token for an
  HttpOnly `roleplay_session` cookie. JavaScript never stores the token; the
  server-set cookie carries it. A specific non-loopback
  `ROLEPLAY_WEB_HOST` refuses to start without a token. A wildcard bind without
  a token requires `ROLEPLAY_ALLOW_INSECURE_WILDCARD=true`; Compose sets it
  because it publishes the port on `127.0.0.1`. A direct `docker run -p` without
  a token is refused. `/api/health`, `/api/session`, `/api/docs` and the
  OpenAPI document remain public.
- Host headers are restricted to localhost, the configured bind host and
  `ROLEPLAY_ALLOWED_HOSTS` (ports are stripped). Mutation origins use the same
  hostname allowlist or exact normalized `ROLEPLAY_ALLOWED_ORIGINS` URLs
  (default ports such as `:443` are normalized). A TLS proxy may set
  `X-Forwarded-Proto: https` so the session cookie is marked `Secure`, even when
  proxy trust is disabled for rate limiting.
- `ROLEPLAY_TRUST_PROXY=true` only when a trusted reverse proxy sets
  `X-Forwarded-For`; otherwise rate limits use the direct socket address. With
  one appending proxy (`$proxy_add_x_forwarded_for`) the rightmost entry is the
  client and the default `ROLEPLAY_TRUST_PROXY_HOPS=1` is correct; set the hop
  count when the chain has more trusted proxies. Never enable proxy trust on a
  directly reachable deployment.
- In-memory rate limits guard API, session unlock, uploads, MCP and media;
  restart clears them. Expired buckets are swept periodically and the map is
  trimmed in batches at its cap, so a new client does not force a full scan.
  Failed token comparisons share one 10/minute budget across every route; a
  correct token resets the budget and is never blocked. Exhausted failures
  return `429 RATE_LIMITED` with `Retry-After`.
- `ROLEPLAY_API_TOKEN` must be at least 32 characters when set; use a generated
  128-bit or stronger random value. Rotating the token requires a restart; the
  session cookie carries the token, so logout only clears the browser copy.
- Media storage is capped globally at 512 MB; individual images are capped at
  20 MB. JSON request bodies are capped at 2 MB and image uploads at 25 MB;
  oversized bodies return `413 PAYLOAD_TOO_LARGE`; wrong media types return
  `415 UNSUPPORTED_MEDIA_TYPE`. A quota-rejected upload removes its variants
  before returning; `pnpm media:prune` remains the maintenance path for
  historical orphans.
- Mutating API requests reject origins outside the allowlist.
- Image import allows only `https` public URLs or files under
  `ROLEPLAY_IMPORT_DIR`; private IPs, redirects to private hosts, SVG and
  oversized images are rejected. Agent-origin remote URLs must match the union
  of `ROLEPLAY_IMAGE_ALLOWED_HOSTS` and the campaign's `imageAllowedHosts`
  (empty lists deny remote fetches) unless the campaign has
  `allowAnyImageHost` enabled; private, loopback and link-local addresses remain
  blocked. Local `imagePath` imports and user uploads are unaffected. Images are
  re-encoded through `sharp`.
- `/api/docs` self-hosts the pinned Scalar bundle at `/api/docs/scalar.js`;
  the docs CSP allows only `'self'` and a per-response nonce. No third-party
  script origin is used.
- Logs are structured, redact database SQL/parameters, and exclude campaign
  prose and secrets.
- Never commit `.env` or `data/`.

## Testing

```bash
pnpm test            # Testcontainers PostgreSQL + MCP + API + UI
pnpm lint
pnpm typecheck
pnpm build
```

Core, MCP and web integration tests use `postgres:18-alpine` via Testcontainers;
Docker must be available. CI uses the same image.

## OpenAPI

- Spec: `/api/openapi.json`
- Scalar UI: `/api/docs`

## Known limitations

- Agent-driven persistence: the server cannot observe chat turns; it relies on
  `turn_commit` and the optional OpenCode enforcer plugin.
- No multiplayer authentication, realtime UI push or dice/VTT features.
- No server-side Google image API; the agent supplies URLs through `image_attach`.
- Bulk transcript import is prompt-driven; bundle import/export is future work.
