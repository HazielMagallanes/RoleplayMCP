# 0027 — Unified coverage, shared integration files and process-level tests

- **Status:** Accepted
- **Date:** 2026-12-19
- **Related:** [0026](../0026-test-architecture-and-risk-suites/README.md)

## Context

ADR 0026 introduced the root risk suites, but package Vitest runs still owned the
coverage thresholds and the root suites were not counted in those totals. Moving
a branch-heavy test from a package into the shared harness would therefore lower
the package score even though total coverage had not changed. The large core test
file also kept its own Testcontainers lifecycle, and demo seeding, migration and
media-prune CLIs were excluded from coverage because their logic ran only at
module import time.

## Decision

- Run every package suite, installer suite and root suite with V8 JSON coverage,
  then merge the raw maps in `scripts/testing/coverage.ts` into one report under
  `coverage/`. Root suites contribute to every package total.
- Enforce all coverage floors as central scope and global gates in the merge
  script. Package configs keep only their source scope and environment.
- Split `packages/core/test/core.test.ts` by domain. The four non-media domains
  move to `tests/integration/core` and use the shared worker-isolated database;
  the media domain stays beside the package so it can use the package's `sharp`
  dependency and media fixtures.
- Export `runMigrations` from `@roleplay/core/migrations`, `runMediaPrune` from
  `@roleplay/core/prune` and `seedDemo` from `@roleplay/core/seed`. Each module
  runs its CLI only when invoked as the process entry point, so logic is covered
  in-process while real subprocess tests verify the CLI contract.
- Test upgrade migrations on an empty scratch database migrated to the schema
  immediately before the PC-image backfill, insert legacy rows, then apply the
  current migrations and verify preservation and backfill.
- Exclude only barrels and thin process bootstraps from coverage. Runtime server
  and stdio entrypoints are exercised by real process tests.

## Consequences

- Coverage is a single honest number: moving tests between package and root
  suites no longer changes totals.
- Package coverage commands still work for local debugging but no longer enforce
  gates alone; `pnpm test:coverage` is the authoritative gate.
- The core integration suite no longer starts a separate container for the
  monolith and is split by domain. Other package integration files can migrate
  incrementally without coverage regressions.
- Process tests add several seconds to the suite but cover graceful shutdown,
  stdio MCP startup, idempotent demo/migrate/prune CLIs and upgrade migrations.
