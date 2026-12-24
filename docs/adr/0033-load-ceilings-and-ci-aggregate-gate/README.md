# 0033 — Load latency ceilings and CI aggregate gate

- **Status:** Accepted
- **Date:** 2026-12-24
- **Related:** [0030](../0030-ci-governance-and-api-compat/README.md), [0031](../0031-cross-browser-matrix-and-visual-baselines/README.md)
- **Partially supersedes:** [0031](../0031-cross-browser-matrix-and-visual-baselines/README.md)

## Context

The HTTP load harness reported per-scenario latency and error counts, but never
failed when results regressed. CI was split into parallel workflows and no
longer emitted the `check` status context required by branch protection, which
would block pull requests even when every job passed. The `hono` dependency also
needed a patched release that respects the workspace minimum release age policy.

## Decision

- Enforce conservative per-scenario ceilings in `pnpm test:load`: zero errors,
  p50 at most 750 ms, p95 at most 1,500 ms and p99 at most 3,000 ms. Allow
  deliberate tuning through `LOAD_MAX_*` environment variables.
- Persist ceilings, violations and `withinCeilings` in
  `performance-results/http.json`; print violated metrics and fail the process
  when any ceiling is exceeded.
- Add an always-running `check` aggregator job to CI that depends on `static`,
  `tests`, `e2e` and `docker-smoke` and succeeds only when all four succeed.
  Keep it aligned with the required branch-protection context.
- Upgrade `hono` to the latest release allowed by the workspace
  `minimumReleaseAge` policy (4.13.27) instead of a same-day release, fixing the
  low-severity advisory without bypassing supply-chain policy.

## Consequences

- Nightly load failures expose severe read-path or runner regressions. Ceilings
  are intentionally generous for shared CI hardware and must be tuned
  deliberately if baseline hardware changes.
- Pull requests keep a single stable required `check` context while retaining
  parallel CI execution.
- Dependency upgrades remain age-gated; security fixes use the newest release
  that satisfies the policy.
