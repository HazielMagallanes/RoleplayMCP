# 0030 — CI governance, changed-line coverage and API compatibility

- **Status:** Accepted
- **Date:** 2026-12-20
- **Related:** [0026](../0026-test-architecture-and-risk-suites/README.md), [0027](../0027-unified-coverage-and-process-tests/README.md), [0029](../0029-query-bundle-budgets-and-mutation-checks/README.md)

## Context

Coverage gates were global per scope, so a pull request could add a new
uncovered branch while staying above the floor. The single CI job serialized
static checks, integration coverage, browser E2E and the Docker smoke test.
OpenAPI response tests checked current behavior but could not flag a breaking
removal relative to the published API, and nightly dependency audits were absent.

## Decision

- Add `pnpm test:coverage:changed`, which parses zero-context git diff hunks from
  the merge base and fails when an executable changed line is uncovered. CI
  passes the pull-request base SHA via `COVERAGE_BASE_REF`.
- Commit the current OpenAPI document as `docs/openapi.json`. `pnpm openapi:check`
  generates the spec from the app and fails on removed paths/operations,
  responses, parameters, content types, properties, enum values or stricter
  request requirements. `pnpm openapi:update` refreshes the baseline for additive
  changes.
- Keep process-only CLI wiring outside V8 instrumentation with explicit
  `v8 ignore start/stop` comments referencing its subprocess tests.
- Split CI into parallel `static`, `tests`, `e2e` and `docker-smoke` jobs.
  Nightly runs mutation, benchmarks and production dependency audits.
- Fetch full history in CI jobs that need a merge base or migration drift check.

## Consequences

- New uncovered lines fail pull requests even when total coverage rises.
- Breaking API changes require an explicit baseline update and review attention;
  additive changes are allowed without failing existing clients.
- CI wall time drops by running independent layers concurrently at the cost of
  repeated dependency installs.
- The generated OpenAPI baseline is large but diffable and excluded from
  Prettier because the generator owns its formatting.
