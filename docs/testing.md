# Testing architecture

Tests are organized by the risk they prove, not by which tool happens to run
them. Every behavior has one primary suite; a higher-level suite repeats it only
when it proves something a cheaper suite cannot, such as a real browser state or
a cross-process boundary.

## Rings and ownership

- **Package-local tests** under `packages/*/test` are fast, white-box tests and
  existing domain integration tests. They may import package internals.
- **Root suites** under `tests/` cover cross-cutting risks through package
  public exports, HTTP, SQL and the filesystem. They must not import package
  source files directly.
- **Browser suites** under `packages/ui/e2e` use Playwright against the built UI
  and running web API.

| Suite                                 | Location                                                                         | Owns                                                                                                                                                                                                                        |
| ------------------------------------- | -------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Unit and contracts                    | `packages/contracts/test`, `packages/*/test`                                     | Schema edge cases, pure calculations, pagination, theme and URL/IP policy.                                                                                                                                                  |
| Component and component accessibility | `packages/ui/test`, `packages/ui/test/a11y`                                      | Labels, roles, focus, keyboard operation and interaction states in jsdom.                                                                                                                                                   |
| Integration                           | `tests/integration`, `packages/core/test`, `packages/web/test`                   | Services, real PostgreSQL, Drizzle transactions, the Hono app, media processing and existing route behavior; the former core monolith is split by domain under `tests/integration/core`.                                    |
| API contract                          | `tests/contract/http`, `tests/contract/ui`, `packages/mcp/test/contract.test.ts` | OpenAPI operation parity with implemented routes, error-envelope shape, documented auth/origin/rate-limit outcomes, response-schema conformance; UI client parsing live server output; MCP docs/schema parity.              |
| Data integrity                        | `tests/data-integrity`                                                           | Direct SQL writes that bypass services, campaign-scope triggers, cascades and database-enforced invariants.                                                                                                                 |
| Concurrency                           | `tests/integration/core/concurrency.test.ts`, `tests/concurrency`                | Overlapping database operations on separate connections (serialized campaign writes, deltas, locks and merge outcomes) and simultaneous HTTP authentication bursts.                                                         |
| Reliability                           | `tests/reliability`                                                              | Behavior under dependency failure and recovery, including database outage at the HTTP boundary.                                                                                                                             |
| Security                              | `tests/security`, policy unit tests, `packages/web/test`                         | Authentication, origin and host checks, rate limits, SSRF, upload limits, headers and log redaction. Browser regression checks cover error and success responses alike.                                                     |
| Performance                           | `tests/performance`, `scripts/testing`                                           | Deterministic response-size, query-count and UI bundle budgets; HTTP load ceilings and pure hot-path benchmarks run nightly.                                                                                                |
| Characterization                      | `tests/characterization`                                                         | Transitional records of observable legacy behavior before a refactor. Each file names its owner and is promoted to a named requirement or removed after the refactor.                                                       |
| End-to-end and browser accessibility  | `packages/ui/e2e`                                                                | Critical journeys, auth/upload writes and axe checks against the built app; isolated PostgreSQL, fixture campaign, server and auth state are owned by global setup. Use the manual accessibility checklist before releases. |

`tests/support` is harness code, not a suite. It owns the migrated PostgreSQL
template, worker database isolation, scratch databases, campaign builders, the
real Hono app factory and the OpenAPI response validator.

Browser tests are self-contained: `packages/ui/playwright.config.ts` invokes
`tests/e2e/global-setup.ts`, which builds the app, starts a pinned PostgreSQL
container, applies migrations, seeds the E2E campaign, launches the built web
server with a test API token, writes authenticated storage state, and tears it
all down. No demo database or pre-running API is reused. Use
`docs/accessibility-checklist.md` for the manual keyboard, zoom and screen-reader
release pass that axe cannot replace.

## Root-suite isolation

`pnpm test:suites` starts one pinned PostgreSQL container, applies migrations
once to a template database and provides the admin connection to workers through
Vitest's provided context. Each fork creates its own database from that
template. Files therefore run in parallel without truncating each other's data.
`SuiteDatabase.reset()` discovers every public table instead of maintaining a
hand-written truncation list.

- Use `openSuiteDatabase()` in `beforeAll` and call `suite.reset()` in
  `beforeEach`. Tests that overlap transactions use `openSecondConnection()`.
- Use `createSuiteApp()` for HTTP tests so the real Hono app, security
  middleware, error envelope and isolated media directory are exercised. Normal
  tests use `app.request()`; only browser and load suites bind a port.
- Build data through public services and small local fixtures. Do not depend on
  the demo seed or on rows left by another test.
- Inject synthetic resolvers, network peers, clocks or failing adapters at
  process edges. Never replace the database or core services in integration,
  integrity, security, concurrency or reliability tests.
- Concurrency tests assert final invariants and allowed outcomes, not sleep
  durations or lock internals.

Select a folder with
`pnpm test:suites tests/security` (or any other suite path). Use
`pnpm --filter @roleplay/core test`, `pnpm --filter @roleplay/web test`,
`pnpm --filter @roleplay/ui test` and the other existing package commands for
targeted package runs.

## Coverage

`pnpm test:coverage` runs every package suite, the root risk suites and the
installer tests with a JSON V8 reporter, then merges the results into one report
under `coverage/` (`summary.txt`, `coverage-summary.json`, `coverage-final.json`,
`lcov.info`). It enforces 100% statements, branches, functions and lines per
file, and every scope and global gate is also 100%. Root suites therefore
contribute to package coverage totals, and moving a test into the shared
harness no longer lowers a package's score.
`pnpm test:coverage:merge` regenerates the merged report from the latest raw
runs without re-running tests. `pnpm coverage:require-100` re-checks the merged
report against the per-file requirement. Reviewed waivers would live in
`scripts/testing/coverage-allowlist.json`; the allowlist is currently empty.
`pnpm coverage:gaps` prints uncovered statement lines, branch locations and
function names per file from the latest merged report; use it as the work queue
for closing remaining files.

Thresholds are central gates in `scripts/testing/coverage.ts`, applied per scope
and globally after merging. They are floors that may only rise; raise the
affected gate in the same change. Only pure re-export barrels and thin
process/browser bootstraps that cannot be loaded meaningfully in-process are
excluded, each with its reason and owning test recorded in the coverage script:
`contracts/src/index.ts` and `core/src/index.ts` (barrels), `mcp/src/index.ts`
and `web/src/index.ts` (`tests/reliability/runtime-entrypoints.test.ts`), and
`ui/src/main.tsx` (browser E2E). `seed/demo.ts`, `db/migrate.ts` and
`media/prune.ts` are covered through exported functions and process-level tests,
and migration upgrades are tested from a scratch database at the prior schema.
Edge coverage uses real PostgreSQL, filesystem and process boundaries, injecting
only at network or system edges such as `node:https`/`node:dns/promises`;
unreachable defensive branches are removed instead of mocked. E2E coverage is
never merged into source coverage.

Meaningful coverage means all of the following, not one global percentage:

1. Critical invariants in this document have an owning test.
2. New or changed behavior has branch-level tests for its meaningful outcomes.
3. Assertions fail when behavior changes; response-schema conformance and
   mutation checks are preferred over snapshots or execution-only tests.
4. Integrity, concurrency, reliability, security, accessibility and performance
   risks are covered by the specialized suites above.
5. Exceptions and characterization tests carry an owner and do not become
   permanent parallel copies of requirements.

Packaged runtime behavior uses real bundled PostgreSQL binaries in
`packages/core/test/local-db.test.ts` and the packaged CLI lifecycle/config
contract in `scripts/opencode/cli.test.ts`; both are part of the 100% per-file
coverage gate. Desktop API mode/CORS and the packaged process entrypoint are
covered by the web/server tests and root runtime-entrypoint suite, and UI
API-base/media/desktop-boot behavior by the UI tests. The Tauri crate has Rust
unit tests for path resolution, data directories, navigation policy, sidecar
spawning/stopping and startup script generation; CI runs `cargo fmt --check`,
`cargo clippy -- -D warnings` and `cargo test` in a dedicated desktop job. The
release workflow builds the Tauri app natively on every target, packages it with
the Node/PostgreSQL runtime, and verifies the staged archive contents; installer
shell scripts are syntax-checked before release, and `scripts/install-scripts.test.ts`
exercises Linux/macOS desktop entries and app links, update-safe installs and
uninstall cleanup against isolated fake bundles.

## Performance and test-quality proof

- `tests/performance/payload-budgets.test.ts` guards response sizes and cursor
  traversal; `query-budgets.test.ts` uses `createDatabase({ onQuery })` to assert
  constant query counts for seeded lists, details and overviews.
- `pnpm test:bundle` guards built UI total raw/gzip size and largest chunk.
- `pnpm test:mutation:fast` / `:full` apply targeted source mutations to contract,
  core utility and media URL/IP policies, require focused tests to fail, and
  always restore the source.
- `pnpm test:load` enforces per-scenario ceilings for errors, p50, p95 and p99
  latency and records results in `performance-results/http.json`; defaults live
  in `scripts/testing/load-budget.ts` and can be tuned with `LOAD_MAX_*`. The
  nightly workflow runs load, mutation and benchmarks; PR CI keeps the
  deterministic query, bundle, property and coverage gates.
- `pnpm test:benchmark` reports ops/sec and p95 for pure hot paths. The nightly
  workflow runs mutation and benchmarks; PR CI keeps the deterministic query,
  bundle, property and coverage gates.

## CI and API compatibility

CI runs four jobs: `static` (format, lint, typecheck, peer checks, audits,
OpenAPI check and migration drift), `tests` (merged coverage, changed-line
coverage, build and bundle budget), `e2e` (isolated built app) and
`docker-smoke` (Compose image). An always-running `check` job depends on all
four and preserves the required branch-protection status when CI is split into
parallel jobs. Nightly adds load ceilings, mutation, benchmarks and audits.

`pnpm test:coverage:changed` compares against `COVERAGE_BASE_REF` (or
`origin/main` locally) and fails on uncovered executable changed lines and
changed branch paths.
`pnpm openapi:check` compares the generated OpenAPI document with the committed
`docs/openapi.json` baseline and fails on breaking removals or stricter request
requirements. Run `pnpm openapi:update` for intentional additive/breaking API
changes and include the baseline diff in review.

## Current critical-behavior map

| Behavior                                                                                               | Primary evidence                                                                      |
| ------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------- |
| Campaign-owned join rows cannot cross campaigns, including on update                                   | `tests/data-integrity/cross-campaign.test.ts`, core service tests                     |
| Deleting a campaign removes every owned row                                                            | `tests/data-integrity/cross-campaign.test.ts`                                         |
| References resolve by id/name/alias with explicit ambiguity and campaign isolation                     | `tests/integration/core/resolvers.test.ts`                                            |
| Concurrent turn deltas and direct adjustments neither lose updates nor conflict                        | `tests/integration/core/concurrency.test.ts`                                          |
| A simultaneous failed-token burst cannot exceed the shared budget                                      | `tests/concurrency/auth-failure-burst.test.ts`                                        |
| Published JSON/media operations match the running app                                                  | `tests/contract/http/openapi.test.ts`                                                 |
| Documented success and error responses match actual bodies                                             | `tests/contract/http/openapi.test.ts`                                                 |
| Protected operations document auth, origin and throttling outcomes                                     | `tests/contract/http/openapi.test.ts`                                                 |
| UI API functions parse live read and mutation responses and reject schema drift                        | `tests/contract/ui/api-consumer.test.ts`                                              |
| MCP docs match registered tools/prompts, advertised schemas and invalid-input recovery                 | `packages/mcp/test/contract.test.ts`                                                  |
| Remote images enforce HTTPS, host allowlists, public DNS pinning, redirect and size caps               | `packages/core/test/media-download-boundaries.test.ts`                                |
| MCP domain tools update, list and return schema-valid campaign/catalog/faction results                 | `packages/mcp/test/tool-workflows.test.ts`                                            |
| MCP prompts render required/optional arguments and reject missing required input                       | `packages/mcp/test/contract.test.ts`                                                  |
| Database outages return generic errors and hardening headers persist on errors                         | `tests/reliability`, `tests/security/security-headers.test.ts`                        |
| Large campaign reads stay bounded and paginate without gaps                                            | `tests/performance/payload-budgets.test.ts`                                           |
| Seeded lists/details stay within constant query counts (no N+1)                                        | `tests/performance/query-budgets.test.ts`                                             |
| Built UI JavaScript stays within total and per-chunk gzip budgets                                      | `scripts/testing/bundle-budget.ts`                                                    |
| Pure policy tests kill the targeted mutation set                                                       | `scripts/testing/mutation-check.ts`                                                   |
| Contract/core utilities hold properties across seeded random inputs                                    | `packages/contracts/test/properties.test.ts`, `packages/core/test/properties.test.ts` |
| Context and overview read models preview prose, honor section toggles and report truncation            | `tests/integration/core/read-models.test.ts`                                          |
| Timeline recording is retry-safe; filters, cursor paging and previews stay consistent                  | `tests/integration/core/events.test.ts`                                               |
| Demo seeding, migration and prune CLIs are idempotent and exit successfully                            | `tests/reliability/process-scripts.test.ts`                                           |
| Web and MCP runtime entrypoints start, serve and shut down cleanly                                     | `tests/reliability/runtime-entrypoints.test.ts`                                       |
| Upgrade migrations preserve legacy data while backfilling PC guards and adding columns                 | `tests/data-integrity/migration-upgrade.test.ts`                                      |
| Failed migrations roll back completely and retry cleanly with the official migration                   | `tests/data-integrity/migration-upgrade.test.ts`                                      |
| Randomized mixed writes preserve every scoped and numeric invariant                                    | `tests/data-integrity/randomized-operations.test.ts`                                  |
| Mid-write disk failure leaves no media row/files and a clean retry succeeds                            | `tests/reliability/storage-faults.test.ts`                                            |
| Browser auth, upload/remove journey, Spanish pages, mobile drawer and light theme pass axe             | `packages/ui/e2e/journeys.spec.ts`, `accessibility.spec.ts`                           |
| Turn commits apply all change types atomically, guard relationships and dedupe concurrent retries      | `packages/core/test/turn.test.ts`                                                     |
| Campaign settings update partially, metadata clears safely, world time is partial and lists cap at 200 | `tests/integration/core/campaign-settings.test.ts`                                    |
| Web read filters, exhausted session budgets and multipart/delete validation return documented outcomes | `packages/web/test/route-boundaries.test.ts`                                          |
| UI home/catalogue/timeline/skills/world/detail pages filter, paginate, redirect and recover            | `packages/ui/test/pages.test.tsx`                                                     |
| Legacy middleware precedence is preserved during extraction                                            | `tests/characterization/http-error-precedence.test.ts`                                |
| Token entry exposes its label, initial focus and error announcement                                    | `packages/ui/test/a11y/token-gate.test.tsx`                                           |
| App shell handles loading, locked, discovery failure and expired session events                        | `packages/ui/test/app.test.tsx`                                                       |
| Theme editor validates contrast and saves presets, fonts and textures                                  | `packages/ui/test/settings.test.tsx`                                                  |
| UI test fixtures satisfy the runtime contracts used by the API client                                  | `packages/ui/test/fixtures.contract.test.ts`                                          |
| Composed pages have no serious axe violations                                                          | `packages/ui/e2e/smoke.spec.ts`                                                       |

## Adding a test

1. Name the invariant, contract or user outcome being protected.
2. Put it in the cheapest suite that crosses the required real boundary.
3. Use the shared harness rather than creating another container or manual
   table-truncation helper.
4. Keep characterization temporary and label its owner.
5. Run the targeted suite, type checking and lint before the full check.
