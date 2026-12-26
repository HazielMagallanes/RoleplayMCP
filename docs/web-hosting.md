# Explicit web hosting (advanced)

RoleplayMCP's default packaged app is the Tauri desktop application. Browser
hosting remains available for advanced users who explicitly want a web server
or container deployment. The ordinary desktop installer does not open a browser
and does not expose a network listener beyond loopback.

## Local explicit web mode

From an installed bundle:

```bash
roleplaymcp web --port=4317
roleplaymcp web --open
```

Or directly from a source checkout:

```bash
pnpm install
pnpm build
pnpm start:web
```

`roleplaymcp web` runs the shared Node/Hono server in web mode: it serves the
built web UI, REST API, `/media`, `/api/openapi.json`, `/api/docs` and `/mcp` on
the configured host and port. It explicitly sets `ROLEPLAY_DESKTOP=0`; the
desktop sidecar uses `ROLEPLAY_DESKTOP=1` and serves only the API for the Tauri
frontend. Desktop campaign chat is disabled in web mode: the Chat navigation
entry is hidden and no chat API routes are registered, keeping browser hosting
read-only for campaign data.

## Docker Compose

```bash
docker compose --profile app up -d --build
```

Open <http://127.0.0.1:4317>. Compose publishes port `4317` on loopback and
applies migrations on startup. This is a development/source path and requires
Docker; end users installing the desktop app do not need Docker.

## Hosting beyond loopback

Do not expose the app to a network without TLS, a reverse proxy and your own
authentication layer. RoleplayMCP is single-user and pre-1.0. If you bind a
specific non-loopback address, `ROLEPLAY_API_TOKEN` is required and must be at
least 32 characters; agents send `Authorization: Bearer <token>` and the browser
exchanges it for an HttpOnly session cookie. Set `ROLEPLAY_ALLOWED_HOSTS` and
`ROLEPLAY_ALLOWED_ORIGINS` for the public hostname, and enable
`ROLEPLAY_TRUST_PROXY` only behind a trusted proxy. See [operations.md](operations.md),
[api.md](api.md) and [SECURITY.md](../SECURITY.md) for the complete security
configuration.

The desktop application does not expose Tauri IPC or filesystem/shell commands
to web content, and desktop mode only adds exact Tauri webview origins to the
API's CORS/origin policy plus `Cross-Origin-Resource-Policy: cross-origin` on
`/media/*` so the embedded UI can render loopback-served images. Those desktop
origins and relaxed media policy are not applied in ordinary web mode.
