# 0007 — Local security boundary and HTTP hardening

- **Status:** Accepted
- **Date:** 2026-12-08
- **Media note:** ADR 0008 replaced the campaign media cap with a global
  512 MB quota and added media-kind deduplication.

## Context

RoleplayMCP is local-first, but it can be pointed at a LAN address, a reverse
proxy or a future multiplayer deployment. The initial HTTP/MCP surface protected
mutations and `/mcp` with an optional token, but reads and media were open, Host
headers were not checked, image downloads trusted a second DNS lookup, and SVG
inputs were accepted despite the documented raster-only policy.

## Decision

- Restrict Host headers to loopback, the configured bind host and an optional
  `ROLEPLAY_ALLOWED_HOSTS` allowlist.
- When `ROLEPLAY_API_TOKEN` is configured, require it for **all** API reads,
  media, mutations and `/mcp`. Agents use a bearer header; the browser exchanges
  the token for an HttpOnly, SameSite=Strict session cookie via `POST
/api/session` and shows an unlock gate on 401.
- Pin the DNS-resolved address used for image downloads, revalidate every
  redirect, reject private/mapped/special IPv6 and IPv4 ranges, and accept only
  JPEG/PNG/WebP/AVIF/GIF raster input. SVG and PDF are rejected.
- Add in-memory rate limits for API, uploads, MCP and media; cap campaign media at
  512 MB and individual images at 20 MB.
- Add a CSP through secure headers, request IDs, route-pattern request logging,
  and redaction of SQL query/parameters from error logs.
- Add Postgres triggers that enforce campaign consistency for join tables, and a
  `pnpm media:prune` maintenance command for orphaned media.
- Run the production container from production dependencies only, with an
  advisory-locked migration step and a healthcheck.

## Consequences

- Local use remains zero-config; security is opt-in through the existing token.
- Remote exposure still requires a reverse proxy/TLS and a real authentication
  layer; this ADR hardens the application boundary but does not implement
  multiplayer accounts.
- Host allowlists must be configured when a reverse proxy hostname is used.
- Image fetching is stricter; unsupported formats and private targets fail with
  actionable errors instead of being silently accepted.
