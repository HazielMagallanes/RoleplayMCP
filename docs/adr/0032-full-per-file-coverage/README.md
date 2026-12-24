# 0032 — Full per-file coverage and unreachable-branch removal

- **Status:** Accepted
- **Date:** 2026-12-23
- **Related:** [0027](../0027-unified-coverage-and-process-tests/README.md), [0030](../0030-ci-governance-and-api-compat/README.md)

## Context

Coverage gates were scope and global percentages plus a per-file 100% mode with
an allowlist. The remaining uncovered statements and branches were mostly media
download stream/deadline failures, PostgreSQL race and lock paths, installer
symlink/rollback branches, roleplay-enforcer lifecycle hooks, UI/web error
states, and defensive guards after database writes or lookups that cannot fail
under the schema, constraints and transaction locks. Mocking those impossible
states would not test behavior; leaving them uncovered would make the per-file
gate meaningless.

## Decision

- Require 100% statements, branches, functions and lines for every in-scope
  executable source file. Ratchet every scope and global gate to 100% and run
  the per-file check in `pnpm test:coverage`.
- Add behavioral edge tests at real boundaries: PostgreSQL triggers, locks and
  two-connection races through Testcontainers; real filesystem and media store;
  temporary installer directories with symlink and rollback cases; real
  subprocesses for CLI, web and stdio MCP entrypoints; and component/app tests
  for UI and web error states. Mock `node:https` and `node:dns/promises` only
  for remote fetch policy and deadline paths at the process boundary.
- Remove unreachable defensive branches and fallbacks instead of mocking
  impossible states: null checks after `.returning()`/resolved-entity lookups,
  unreachable exhaustive defaults and redundant helper fallbacks. Keep real
  failure mapping for database, storage, installer and network errors. Persist
  repaired media variants in the same transaction as the file repair.
- Keep `scripts/testing/coverage-allowlist.json` empty. Only five reviewed files
  remain excluded from instrumentation: two pure re-export barrels and three
  thin process/browser bootstrap entrypoints covered by runtime/E2E tests. Each
  exclusion records its reason and owning test in `scripts/testing/coverage.ts`.

## Consequences

- Coverage cannot regress in any in-scope file; new behavior needs branch-level
  tests in the appropriate package or root suite.
- Edge tests sometimes need database triggers, race orchestration, real
  subprocesses or boundary mocks, so their setup is heavier than isolated unit
  tests.
- Removed guards rely on schema/transaction invariants; those assumptions must
  be revisited if the persistence layer or locking model changes.
