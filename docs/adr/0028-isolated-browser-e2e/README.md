# 0028 — Isolated browser E2E fixtures and production-build server

- **Status:** Accepted
- **Date:** 2026-12-19
- **Related:** [0026](../0026-test-architecture-and-risk-suites/README.md), [0027](../0027-unified-coverage-and-process-tests/README.md)

## Context

Playwright reused a Compose database seeded with the demo campaign and a local
API already running on port 4317. Runs could inherit stale mutations, needed
manual migration/seed steps in CI, and did not exercise the built web server.
Browser coverage had no authenticated write journey and only axe checks on
English pages with no open overlay or alternate theme.

## Decision

- `packages/ui/playwright.config.ts` has no external web server. Its
  `globalSetup` builds the application, starts a dedicated pinned PostgreSQL
  Testcontainer, applies migrations, seeds a fresh fixture campaign and starts
  `packages/web/dist/index.js` on an isolated E2E port with a test API token.
- Global setup writes Playwright authenticated storage state for normal tests
  and removes it, the server, temporary media and the container on teardown.
  Authentication itself is tested in a cookie-free browser context.
- E2E journeys cover token rejection/unlock and PC portrait upload/removal
  against the built app.
- Accessibility specs check composed pages in Spanish, the open mobile
  navigation and a light-theme settings state with axe, in addition to the
  existing English page checks.
- A manual keyboard, zoom, high-contrast and screen-reader checklist covers the
  checks axe cannot prove.

## Consequences

- `pnpm test:e2e` is self-contained and requires only Docker and Chromium.
  CI no longer seeds a shared database before running it.
- Tests mutate their own disposable campaign/database and can exercise writes.
- Each run pays a build and container startup cost and uses a dedicated port
  (`E2E_PORT`, default 4347). Set `E2E_PORT` if that port is occupied.
