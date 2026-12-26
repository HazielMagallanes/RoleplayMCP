# Architecture Decision Records

ADRs are append-only. Supersede a decision with a new ADR and mark the old one as
superseded rather than rewriting history.

| ADR                                                                 | Status                       | Decision                                                              |
| ------------------------------------------------------------------- | ---------------------------- | --------------------------------------------------------------------- |
| [0001](0001-typescript-postgres-drizzle/README.md)                  | Accepted                     | TypeScript workspace, PostgreSQL, Drizzle, Hono, React                |
| [0002](0002-turn-commit-and-scene-events/README.md)                 | Accepted                     | `turn_commit`, hidden turn log, curated scene events                  |
| [0003](0003-media-pipeline/README.md)                               | Accepted                     | Disk media store, `sharp` variants, agent-assisted art                |
| [0004](0004-theming-and-i18n/README.md)                             | Accepted                     | Per-campaign palette, accessible contrast, EN/ES UI                   |
| [0005](0005-agent-persistence-and-opencode-enforcer/README.md)      | Accepted                     | Agent-driven persistence and optional OpenCode enforcer               |
| [0006](0006-slate-default-and-flat-overview/README.md)              | Accepted                     | Slate default, flat overview hero, quieter navigation                 |
| [0007](0007-local-boundary-and-http-hardening/README.md)            | Accepted                     | Host/token boundary, SSRF pinning, rate limits, CSP and DB integrity  |
| [0008](0008-proxy-origins-idempotency-and-media/README.md)          | Accepted                     | Proxy origins, retry-safe turns, global media quota and stricter a11y |
| [0009](0009-second-audit-hardening/README.md)                       | Partially superseded by 0038 | Bounded reads, canonical retries and media maintenance                |
| [0010](0010-scoped-opencode-roleplay-agent/README.md)               | Accepted                     | Scoped Roleplay agent and local-stdio OpenCode installer              |
| [0011](0011-public-distribution-license-and-translations/README.md) | Accepted                     | MIT license, translations layout and community files                  |
| [0012](0012-serialized-campaign-writes/README.md)                   | Accepted                     | Serialized campaign writes and atomic deltas                          |
| [0013](0013-api-cursor-and-bounded-read-contract/README.md)         | Accepted                     | Cursor errors, bounded-read metadata and campaign shell               |
| [0014](0014-media-fetch-deadlines-and-reference-safety/README.md)   | Partially superseded by 0016 | Media fetch deadlines, variant repair and reference locking           |
| [0015](0015-read-model-granularity/README.md)                       | Accepted                     | Campaign shell and card-oriented overview read models                 |
| [0016](0016-media-prune-grace-and-locking/README.md)                | Partially superseded by 0020 | Media prune grace period, reference locking and quota-failure cleanup |
| [0017](0017-agent-filesystem-and-network-scope/README.md)           | Accepted                     | Roleplay agent filesystem/network permission scope                    |
| [0018](0018-audit-hardening/README.md)                              | Accepted                     | Nullable updates, serialized theme writes and media key locking       |
| [0019](0019-audit-hardening-responsive-reads/README.md)             | Accepted                     | Partial stat updates, bounded text, media errors and installer safety |
| [0020](0020-media-parser-and-quota-hardening/README.md)             | Accepted                     | Linear Open Graph parsing and quota-rejected media cleanup            |
| [0021](0021-auth-failure-budget-and-proxy-hops/README.md)           | Accepted                     | Shared auth failure budget, token strength and trusted-proxy hops     |
| [0022](0022-agent-image-egress-and-pc-image-guard/README.md)        | Partially superseded by 0025 | Image host allowlist, per-call approval and sticky PC image guard     |
| [0023](0023-self-hosted-api-docs/README.md)                         | Accepted                     | Pinned local Scalar bundle and nonce-based docs CSP                   |
| [0024](0024-agent-scoped-roleplay-enforcer/README.md)               | Accepted                     | Agent-scoped enforcer detection and exact roleplay tool names         |
| [0025](0025-user-controlled-image-host-allowlist/README.md)         | Extended by 0036             | Per-campaign user opt-out from the image host allowlist               |
| [0026](0026-test-architecture-and-risk-suites/README.md)            | Accepted                     | Risk-organized test suites and shared integration harness             |
| [0027](0027-unified-coverage-and-process-tests/README.md)           | Accepted                     | Unified coverage, shared integration files and process tests          |
| [0028](0028-isolated-browser-e2e/README.md)                         | Accepted                     | Isolated browser E2E fixture and built application                    |
| [0029](0029-query-bundle-budgets-and-mutation-checks/README.md)     | Accepted                     | Query/bundle budgets, property checks and targeted mutation guards    |
| [0030](0030-ci-governance-and-api-compat/README.md)                 | Accepted                     | CI governance, changed-line coverage and API compatibility            |
| [0031](0031-cross-browser-matrix-and-visual-baselines/README.md)    | Partially superseded by 0033 | Cross-browser matrix, visual baselines and load reporting             |
| [0032](0032-full-per-file-coverage/README.md)                       | Accepted                     | Full per-file coverage and unreachable-branch removal                 |
| [0033](0033-load-ceilings-and-ci-aggregate-gate/README.md)          | Accepted                     | Load latency ceilings, CI aggregate gate and age-gated hono patch     |
| [0034](0034-complete-mcp-tool-annotations/README.md)                | Accepted                     | Complete explicit MCP tool annotations and annotation contract test   |
| [0035](0035-self-contained-packaged-installer/README.md)            | Partially superseded by 0037 | Self-contained bundled Node.js + PostgreSQL per-user installer        |
| [0036](0036-per-campaign-image-host-allowlist/README.md)            | Accepted                     | Per-campaign editable image host allowlist and settings UI            |
| [0037](0037-tauri-desktop-app/README.md)                            | Accepted                     | Tauri desktop app as default UI with explicit web hosting mode        |
| [0038](0038-bigint-stat-values/README.md)                           | Accepted                     | Signed 64-bit stat values with decimal-string API boundaries          |
| [0039](0039-desktop-campaign-chat/README.md)                        | Extended by 0040             | Desktop campaign chat backed by local OpenCode via sidecar proxy      |
| [0040](0040-existing-opencode-session-linking/README.md)            | Accepted                     | Link existing OpenCode sessions to campaigns without modifying them   |
