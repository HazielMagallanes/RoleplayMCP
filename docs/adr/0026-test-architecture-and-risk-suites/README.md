# 0026 — Test architecture and risk-based suites

- **Status:** Accepted
- **Date:** 2026-12-19
- **Related:** [0012](../0012-serialized-campaign-writes/README.md), [0018](../0018-audit-hardening/README.md), [0021](../0021-auth-failure-budget-and-proxy-hops/README.md), [0024](../0024-agent-scoped-roleplay-enforcer/README.md)

## Context

The package test suites had strong domain coverage, real PostgreSQL containers
and focused security cases, but several risks had no clear owner. Cross-cutting
invariants were embedded in large package test files, each Testcontainers suite
started its own database and ran files sequentially, and the truncation list
was maintained by hand. HTTP contract drift, direct-SQL integrity outside two
join tables, database outages at the HTTP boundary, and bounded payloads for
large campaigns were either implicit or untested.

A single coverage percentage would not fix those gaps and could hide them by
excluding difficult modules. The project needs an architecture where each test
answers a specific question at the cheapest layer that can answer it.

## Decision

- Keep fast unit, component and existing domain integration tests local to each
  package. Put shared-risk suites at the repository root under `tests/`, using
  only public package exports and real boundaries.
- Introduce `tests/support` with a migrated PostgreSQL template, one cloned
  database per Vitest fork, runtime table discovery for cleanup, public-service
  fixtures and a real Hono app factory. Package tests keep their existing
  harness until domain files are migrated; the root harness is the required
  path for new cross-cutting suites.
- Add dedicated suites for HTTP contracts, data integrity, concurrency,
  reliability, security boundaries, performance budgets and temporary
  characterization tests. Existing branch-heavy campaign-write concurrency
  tests remain in `@roleplay/core` so they continue to contribute to that
  package's coverage gate; the root concurrency suite owns HTTP-level races.
  Browser E2E and axe checks remain in the UI package.
- Expose the side-effect-free web application through `@roleplay/web/app` so
  root suites can exercise the complete HTTP stack without starting the daemon.
  The package index remains the process entry point.
- Require every characterization file to state its owner and whether each case
  is intended behavior or incidental ordering. Characterization tests use
  external outputs and are promoted or removed after the refactor.
- Keep structural coverage enforcement in package Vitest configs and raise
  thresholds as tests are added. Root risk suites do not inflate structural
  coverage; they guard invariants that coverage percentages do not express.
- Use deterministic performance budgets (payload sizes and complete cursor
  traversal over a large fixture) in regular runs. Latency and load benchmarks
  need dedicated environments and are not hard pull-request gates.

## Consequences

- Cross-cutting tests run in parallel against isolated databases and share one
  container per root run, making new risk suites cheaper to add.
- A missing OpenAPI outcome or cross-campaign trigger now fails in a focused
  suite rather than requiring a search through a large test file.
- The web package has one additional public export, `./app`, with no process
  side effects.
- Package-level tests and coverage remain stable while root suites grow. Moving
  further domain files into `tests/integration` is an incremental follow-up,
  not a prerequisite for the architecture.
- The current critical-behavior map, harness rules and suite commands live in
  [`docs/testing.md`](../../testing.md).

## Alternatives considered

- Move every test to a root directory immediately: creates a large,
  behavior-neutral diff and temporarily weakens package target commands.
- One universal test file per package: fewer files, but couples unrelated risks,
  forces sequential execution around shared state and hides ownership.
- Merge browser coverage into one global percentage: expensive, noisy and easy
  to misread; browser journeys do not replace failure, integrity or security
  tests.
- Use snapshot-only API contracts: detects any change but does not explain
  whether a response is valid or whether required auth and error outcomes are
  documented. Schema conformance and route parity provide a better oracle.
