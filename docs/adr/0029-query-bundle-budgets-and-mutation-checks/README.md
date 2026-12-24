# 0029 — Query budgets, bundle budgets, property checks and mutation guards

- **Status:** Accepted
- **Date:** 2026-12-20
- **Related:** [0027](../0027-unified-coverage-and-process-tests/README.md), [0028](../0028-isolated-browser-e2e/README.md)

## Context

Payload-size budgets caught unbounded responses, but not N+1 queries or UI
bundle growth. Coverage gates showed executed code, not whether assertions could
detect changed behavior. Performance measurements on shared CI runners are too
noisy to use as hard latency gates, and Stryker is not part of the dependency
set.

## Decision

- Add an optional `onQuery` instrumentation hook to `createDatabase` (off by
  default, zero overhead in production) and assert constant query counts for
  overview, lists, detail sheets, events and world reads against seeded data.
- Check built UI JavaScript budgets in `scripts/testing/bundle-budget.ts` for
  total raw/gzip size and largest chunk; run it after build in PR CI and
  `pnpm check`.
- Add seeded property-style tests for slug normalization, WCAG contrast math,
  cursor round-trips, preview bounds and LIKE escaping; failures are
  deterministic and reproducible from fixed seeds.
- Add a lightweight targeted mutation runner for pure contracts policy
  functions. Each mutant is applied briefly, the relevant test files must fail,
  and the original source is restored in `finally`. A surviving mutant blocks
  the check and requires a stronger assertion.
- Add a pure hot-path benchmark script reporting ops/sec and p95 per call. It
  runs in the nightly workflow and writes machine-readable results, but has no
  absolute latency gate because runner hardware varies.
- Run mutation and benchmarks nightly; keep deterministic query, bundle,
  property and coverage gates in pull requests.

## Consequences

- N+1 regressions and bundle growth fail in ordinary PR checks without timing
  flakiness.
- Mutation checks forced two real assertion gaps in contrast/title policy tests
  to be closed; the targeted set is intentionally small and fast rather than a
  full mutation platform.
- Benchmarks provide trend data for nightly runs; a dedicated environment is
  still required before making latency an enforced budget.
