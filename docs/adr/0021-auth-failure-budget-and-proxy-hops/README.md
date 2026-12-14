# 0021 — Auth failure budget and trusted-proxy hops

- **Status:** Accepted
- **Date:** 2026-12-13

## Context

The security audit found that the 10/min brute-force budget was attached only to
`POST /api/session`, while the same static token was verified under `/api/*`
(300/min), `/media/*` (600/min) and `/mcp` (120/min). An unauthenticated client
could therefore test about 1,020 token guesses per minute, with clean 401/404 and
session oracles. It also found that `clientAddress()` trusted the leftmost
`X-Forwarded-For` entry, which a proxy that appends (`$proxy_add_x_forwarded_for`)
inherits from the client.

The audit recorded both as needing validation because the deployed token
strength, exposure and proxy configuration were not visible. The owner confirmed
them as vulnerabilities.

## Decision

- Add a bounded failed-token budget (10 failures/minute per client) shared by
  every token-bearing route. A valid token is verified first, resets the budget
  and is never blocked; invalid attempts return 401 until the budget is
  exhausted, then 429 with `Retry-After`.
- Enforce a minimum `ROLEPLAY_API_TOKEN` length of 32 characters when configured.
- When `ROLEPLAY_TRUST_PROXY=true`, select the entry appended by the trusted
  proxy from the right (`parts.length - ROLEPLAY_TRUST_PROXY_HOPS`, default 1)
  instead of the leftmost entry. Fall back to `X-Real-IP` or the socket.
- Apply `isAllowedOrigin()` to `POST /mcp` as defense in depth.

## Consequences

- Route-specific request buckets remain, but failed guesses consume one shared
  budget; a correct token always works.
- Existing short tokens must be rotated at startup.
- Proxies that overwrite `X-Forwarded-For` continue to work; append-style proxies
  now yield the real peer address. Multi-proxy chains set the hop count.

## Alternatives considered

- Counting attempts inside each route: still permits the sum of route budgets.
- Taking the rightmost entry unconditionally: wrong for chains of more than one
  trusted proxy; the hop count makes the trust explicit.
- Removing cookie auth from `/mcp`: stronger isolation, but breaks the documented
  browser-free MCP flow and the SDK already enforces JSON/Accept headers.
