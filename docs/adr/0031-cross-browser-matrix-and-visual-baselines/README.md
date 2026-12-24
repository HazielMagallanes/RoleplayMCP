# 0031 — Cross-browser matrix, visual baselines and load reporting

- **Status:** Partially superseded by [0033](../0033-load-ceilings-and-ci-aggregate-gate/README.md)
- **Date:** 2026-12-20
- **Related:** [0028](../0028-isolated-browser-e2e/README.md), [0029](../0029-query-bundle-budgets-and-mutation-checks/README.md), [0030](../0030-ci-governance-and-api-compat/README.md)

## Context

PR browser tests ran Chromium only. Regressions could slip through in Firefox or
WebKit, and layout/theme changes had no visual baseline. The load harness needed
to report production-like read latency without introducing noisy gating on shared
CI runners.

## Decision

- Keep Chromium as the required PR browser and run Firefox/WebKit through the
  nightly matrix selected by `E2E_BROWSERS`; force one worker for multi-browser
  runs because E2E fixtures are shared within one run.
- Add Chromium-only visual snapshots for the overview and light/parchment
  settings state with animations disabled and 1% pixel tolerance. Update them
  explicitly with `--update-snapshots`.
- Run the HTTP read load harness nightly (`pnpm test:load`), write per-scenario
  p50/p95/p99, throughput and error counts to `performance-results/http.json`,
  and publish results with coverage/Playwright artifacts. Regression ceilings
  wait for three stable nightly baselines.
- Keep crash/restart persistence tested via real `SIGKILL` and restart using the
  same database and media directory, and interleave a second campaign in the
  randomized invariant suite.

## Consequences

- Linux snapshot baselines are platform-specific and require explicit updates.
- Cross-browser dependencies are installed in nightly CI; local machines need
  the corresponding Playwright host libraries.
- Latency numbers are trend data rather than brittle PR gates; deterministic
  query/payload/bundle budgets remain the PR guards.
