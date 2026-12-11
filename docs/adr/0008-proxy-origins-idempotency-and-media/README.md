# 0008 — Proxy origins, idempotent turns and stricter media/a11y boundaries

- **Status:** Accepted
- **Date:** 2026-12-08
- **Cookie note:** ADR 0009 clarifies that the HttpOnly cookie carries the
  server-set token; JavaScript never reads or stores it.

## Context

The first hardening pass made the HTTP boundary local-first, but a follow-up audit
found that rate limits trusted client-supplied forwarding headers, reverse-proxy
mutations failed the localhost-only origin check, browser auth still persisted the
raw token in `localStorage`, and retried `turn_commit` calls could apply a turn
twice. It also confirmed that the theme validator did not cover muted text or the
primary-button foreground, and that the media quota counted only the full variant.

## Decision

- **Proxy support:** Host and mutation-origin checks share one hostname allowlist
  (`ROLEPLAY_ALLOWED_HOSTS`); `ROLEPLAY_ALLOWED_ORIGINS` adds exact
  scheme/port origin matches for reverse proxies. `ROLEPLAY_TRUST_PROXY` is
  opt-in; when disabled, rate limiting uses the socket address and ignores
  `X-Forwarded-For`.
- **Browser auth:** the UI exchanges the API token for an HttpOnly session cookie
  and never stores the token. `GET /api/session` exposes only
  `{ tokenRequired, authenticated }`; Bearer tokens remain for agents.
- **Turn idempotency:** `turn_commit` accepts `clientTurnId`; if omitted and a
  session reference exists, a deterministic payload fingerprint is used. Without
  a session reference, the fingerprint is scoped to a five-minute retry window.
  A unique `(campaign_id, idempotency_key)` index returns the original event on
  retry instead of applying deltas twice.
- **Media:** SHA-256 deduplication includes the media kind; the quota counts all
  variants globally (512 MB). Failures during the insert remove the just-written
  variants, and import files are size-checked before reading.
- **Accessibility:** text, muted text and accent text must reach 4.5:1 against
  background, surface and elevated surfaces. The primary-button foreground is
  chosen from dark/light by contrast. Light/custom themes apply their
  `color-scheme`, and the loading state is translated.
- **Database defense in depth:** CHECK constraints cover importance, influence,
  affinity, trust, standing, mastery, quantity, stat ranges and media dimensions;
  an inventory trigger rejects cross-campaign `acquired_event_id` references.
- **MCP output schemas:** every tool declares a field-level `outputSchema` so
  structured results are discoverable and client-validatable.
- **Operations:** CI now runs the production image and checks its health, and
  verifies migration drift. The docs CSP is scoped to `/api/docs`; production UI
  builds do not publish source maps.

## Consequences

- Reverse proxies work without weakening the default localhost posture.
- `turn_commit` is safe to retry; callers that intentionally repeat an identical
  turn in the same session should pass a fresh `clientTurnId`.
- The global media quota is a single storage budget rather than a per-campaign
  budget; operators should monitor `data/media`.
- Custom themes are stricter; a palette with low-contrast muted or accent text is
  rejected with an actionable message.
