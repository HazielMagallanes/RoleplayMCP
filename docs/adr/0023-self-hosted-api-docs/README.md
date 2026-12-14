# 0023 — Self-hosted API reference bundle

- **Status:** Accepted
- **Date:** 2026-12-13

## Context

`/api/docs` is public and its CSP allowed inline scripts plus
`https://cdn.jsdelivr.net`. The installed Scalar renderer emitted an unversioned,
SRI-less ESM import of `@scalar/api-reference`, so the executable browser code
was resolved outside the lockfile, the 7-day release-age policy and integrity
checks. It ran in the same origin as the `roleplay_session` cookie.

## Decision

- Add an exact-pinned `@scalar/api-reference` dependency (lockfile integrity and
  the workspace release-age policy apply).
- Serve its prebuilt UMD bundle from `/api/docs/scalar.js` and render the docs
  page with that local `cdn` URL.
- Generate a per-response nonce and set the docs CSP to
  `script-src 'self' 'nonce-…'`; remove the CDN and script `'unsafe-inline'`.
  Keep style `'unsafe-inline'` for Scalar's injected styles.
- Keep `/api/docs`, `/api/openapi.json` and the local bundle public; both docs
  responses remain `no-store`/locally cached as appropriate.

## Consequences

- The docs page works without a third-party script origin and the executable
  bundle is version-pinned and lockfile-controlled.
- The web package and runtime image carry the Scalar browser bundle and its
  dependencies.
- Updating Scalar requires a dependency bump and a normal lockfile review.

## Alternatives considered

- Pinned CDN URL plus SRI: smaller dependency tree but still requires network
  access and a manually maintained hash.
- Replacing Scalar with a minimal viewer: removes the dependency but loses the
  interactive reference; not needed for this fix.
