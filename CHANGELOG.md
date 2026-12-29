# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.5.2] - 2026-12-28

### Added

- Item and skill catalogue cards now open an accessible detail dialog with the
  full description, lore, modifiers and holders, including keyboard focus
  trapping, Escape/backdrop dismissal and focus restoration to the card.

## [0.5.1] - 2026-12-28

### Fixed

- Desktop campaign chat now updates reliably after sending a message: the user
  message appears immediately, replies are fetched through snapshot polling as a
  fallback if SSE events are missed or delayed, and live events are consumed via
  native `EventSource` connections.

## [0.5.0] - 2026-12-26

### Added

- Native **Campaign Chat** in the desktop app: one persistent OpenCode session
  per campaign (mapped in `campaign_chat_sessions`, migration `0015`), streaming
  replies and tool activity over SSE, Stop/interrupt, OpenCode permission
  approvals (once/always/reject) and question-form answers/cancel. A sidecar-owned
  `opencode serve` process on loopback with a random per-launch password reuses
  your local OpenCode login/configuration without storing provider keys; missing
  or unauthenticated CLI returns a clear unavailable state. Chat is desktop-only;
  browser hosting remains read-only and hides it. See ADR 0039.
- Existing campaigns can link an already-running OpenCode session from a
  searchable, paginated chooser before starting chat, and can later switch to
  another session with confirmation. Linking only stores the campaign mapping
  (unique per OpenCode session in migration `0016`) and never renames, edits or
  injects messages into the adopted session; the UI also offers an explicit
  option to start a new dedicated chat instead. See ADR 0040.

### Changed

- Desktop campaign chat now places the message composer at the top with the
  newest message beneath it and older history below; the desktop Chat sidebar
  link sits between Overview and Characters.

## [0.4.0] - 2026-12-26

### Changed

- Character stats now support signed 64-bit values (`-9223372036854775808` to
  `9223372036854775807`) instead of a 1,000,000 cap. Stat values, bounds and
  maxima are stored as PostgreSQL `bigint` and serialized as decimal strings in
  API/MCP responses; inputs accept safe integer numbers or decimal strings, and
  the UI progress bars use BigInt arithmetic.

## [0.3.0] - 2026-12-25

### Added

- Tauri 2 desktop app as the default packaged UI: embedded React codex assets
  render immediately while a bundled Node API sidecar starts PostgreSQL on an
  ephemeral loopback port; native desktop launchers/shortcuts replace the
  system-browser default on Linux, macOS and Windows.
- Explicit `roleplaymcp web` mode and `docs/web-hosting.md` for advanced browser
  hosting deployments; `roleplaymcp start` now opens the desktop app. Desktop
  API mode serves no static UI, accepts only exact Tauri origins for CORS/origin
  checks, strips web token/browser env from its sidecar and logs startup/backend
  output to `desktop.log`.
- Tauri app packaging in release archives, Rust unit tests plus desktop CI job
  (fmt/clippy/test), media/API-base resolution and desktop boot retry in the UI,
  lazy Scalar docs loading, and ADR 0037.
- Desktop launchers for the packaged app: Linux also writes an executable XDG
  Desktop entry next to the app-menu item, macOS links
  `~/Desktop/RoleplayMCP.app` next to `~/Applications/RoleplayMCP.app`, and
  Windows adds a Desktop `RoleplayMCP.lnk` next to the Start Menu shortcut;
  updates recreate them and uninstall removes them.

### Fixed

- Desktop mode serves `/media/*` with `Cross-Origin-Resource-Policy: cross-origin`
  so the embedded Tauri UI can render campaign images from the loopback sidecar;
  web hosting keeps `same-origin`.

### Changed

- Refreshed README screenshots with the real _Phantom of Universe 7_ campaign and added a timeline preview.
- README and Spanish translation now present the Tauri desktop app as the default
  UI and open path; `pnpm dev` and web hosting are documented as development or
  explicit browser-hosting workflows.

## [0.2.0] - 2026-12-24

### Added

- Per-campaign editable allowed image host list (`imageAllowedHosts`) with a
  dedicated **Images** panel in Settings; hosts are validated, normalized,
  stored in `campaigns.image_allowed_hosts` and combined with
  `ROLEPLAY_IMAGE_ALLOWED_HOSTS` unless the existing `allowAnyImageHost` bypass
  is enabled with its confirmation and persistent security warning.
- Self-contained one-command installers for Linux x64/arm64, macOS x64/arm64
  and Windows x64 that bundle Node.js and native PostgreSQL binaries, install
  per user without Docker, WSL, admin rights or system services, configure
  OpenCode automatically with absolute bundled paths, launch the codex in the
  system browser, and support updates and uninstall while preserving campaign
  data.
- Packaged runtime CLI (`setup`, `start`, `stop`, `status`, `uninstall`) and
  embedded per-user PostgreSQL lifecycle with random credentials, loopback-only
  binding, startup locking, migrations and `ROLEPLAY_DATA_DIR` override; new
  `docs/install.md`, ADR 0035, README Download sections (English/Spanish) and
  native multi-platform release workflow publishing checksummed archives.
- Visible roadmap TODOs for additional AI agents (Claude Code, Codex CLI, Cursor,
  Windsurf), an embedded-browser desktop app and Windows/macOS code signing.

### Fixed

- Buttons no longer animate background colors, so theme preview and primary
  actions keep valid contrast during theme switches in WebKit as well as
  Chromium and Firefox; E2E accessibility failures include axe failure
  summaries.

### Added

- Every MCP tool now publishes explicit boolean `readOnlyHint`,
  `destructiveHint`, `idempotentHint` and `openWorldHint` annotations matching
  its handler behavior, enforced by the MCP contract suite for directory
  compatibility.

- HTTP load checks now enforce per-scenario error and p50/p95/p99 latency
  ceilings with configurable `LOAD_MAX_*` limits; CI has an aggregate `check`
  job that preserves the required branch-protection context across parallel
  jobs.
- Corrected moved test paths in `docs/testing.md` and added ADR 0033; upgraded
  `hono` to 4.13.27 to resolve the low-severity AWS Lambda host-header advisory
  while honoring the minimum release age policy.

- Per-file 100% statements, branches, functions and lines across contracts,
  core, MCP, UI, web, installer and roleplay-enforcer; all scope and global
  coverage gates are now 100%, `pnpm test:coverage` enforces the per-file
  requirement, and the reviewed allowlist is empty.
- Behavioral edge coverage for media download deadlines/streams, media service
  variant repair and races, campaign locks, turn edge updates, UI/web error
  paths, installer symlink rollback and enforcer hooks; removed unreachable
  defensive branches and persisted repaired media variants.
- ADR 0032 records the full per-file coverage and unreachable-branch removal
  decisions.

- Root risk-test suites and a shared, worker-isolated PostgreSQL harness for
  HTTP/OpenAPI contracts, direct-SQL campaign integrity, concurrent auth
  failures, database-outage reliability, security headers, payload budgets and
  temporary behavior characterization; see `docs/testing.md` and ADR 0026.
- Component accessibility tests for token entry focus, labelling and error
  announcements; app-shell session lifecycle, theme-editor and API-client tests;
  UUID-valid UI fixtures checked against shared runtime contracts.
- MCP surface contract tests for tool/prompt documentation parity, advertised
  schemas, structured results and recovery after invalid input, plus UI API
  consumer contract tests against live server responses.
- Image-download security boundary tests for URL credentials, private/mapped
  addresses, DNS pinning, allowlist wildcards, redirect revalidation, content
  type and size limits; MCP workflow tests for campaign, character, event,
  skill, item, inventory and faction tools.
- Core resolver tests for id/name/alias lookup, ambiguity candidates, defaults
  and campaign isolation, plus context/overview preview and truncation tests.
- Timeline tests for retry-safe recording, partial updates, turn/kind/entity
  filters, cursor paging, prose previews and per-character history.
- Turn-commit tests for inventory removal, faction/status/world/time updates,
  world-section upserts, relationship guardrails and concurrent retry dedupe.
- MCP prompt rendering tests for required and optional campaign, premise and
  transcript arguments, including rejected missing required arguments.
- Campaign shell/settings tests for partial image-policy updates, nullable
  metadata clearing, partial world-time updates, slug suffixes and list caps.
- Web route boundary tests for filtered read queries, session rate limiting,
  multipart upload validation and image-deletion entity validation.
- UI catalogue-page tests for role/status/type/rarity filters, debounced search,
  cursor-backed “show more”, empty states and retry recovery.
- Timeline, skills and world page tests for turn/kind filters, grouped undated
  events, truncation notices, pagination and empty/error recovery.
- Home redirect/empty/error states and overview/character/faction detail
  retry-recovery tests.
- Unified V8 coverage across package, installer and root suites with central
  scope gates; split core integration tests by domain under the shared harness.
- Process-level tests for demo seeding, migrations, media prune, graceful web
  shutdown and stdio MCP startup, plus upgrade-migration backfill coverage.
- Deterministic randomized data-integrity tests, failed-migration rollback
  tests and a mid-write storage-fault cleanup/retry test.
- Self-contained Playwright setup that builds the app, owns an isolated
  PostgreSQL fixture and web server, tests token unlock and portrait
  upload/removal, and runs axe checks in Spanish, open mobile navigation and a
  light theme; added the manual accessibility release checklist.
- Query-count budgets via optional `onQuery` database instrumentation, built UI
  bundle-size budgets, seeded property tests, targeted mutation checks and a
  nightly benchmark workflow; added `pnpm test:bundle`, `test:mutation` and
  `test:benchmark`.
- Per-file `coverage:require-100` mode with reviewed allowlist; MCP and
  contracts now at 100% statements, branches, functions and lines.
- Config edge-path tests, schema client-default contract coverage and
  image-upload validation/error tests; raised core/UI/global gates.
- Campaign layout mobile focus-trap/campaign-switch/error tests, raising UI
  coverage to 92.2% statements and 80.8% branches.
- Web security/limiter/error helper tests, raising web coverage to 95.3%
  statements and 85.6% branches.
- Coverage gap reporting command and expanded MCP optional-branch coverage.
- Optional MCP filter/context branches and display/bar formatting coverage,
  raising MCP branch coverage to 76.9% and UI branch coverage to 78.7%.
- Crash/restart media persistence test, interleaved two-campaign randomized
  invariants, Chromium visual baselines for overview and light-theme settings,
  and a release accessibility record template.
- Expanded mutation checks for core utilities and media URL/IP policy, OpenAPI
  checker unit tests and base-ref comparison, crash-safe CLI failure tests,
  migration-prefix upgrades, HTTP read load harness, cross-browser nightly E2E
  matrix, artifact uploads and changed-branch coverage enforcement; added the
  accessibility release record template.
- Changed-line coverage enforcement, committed OpenAPI compatibility baseline
  with `openapi:check`/`openapi:update`, parallel CI jobs for static checks,
  tests, isolated E2E and Docker smoke, and nightly dependency audits.
- Campaign shell endpoint `GET /api/campaigns/:campaign/meta` so the layout does
  not fetch the full overview on every page.
- Additive `truncated` metadata on character and faction detail sheets.
- `Parchment` light preset and a locally bundled Source Sans body font.
- Runtime Zod validation of UI API responses and a recoverable render error
  boundary.
- Coverage thresholds and type-aware ESLint rules in CI.
- `skill_adjust` for delta mastery changes; `skill_assign` is now absolute-only.
- Separate `stats_set` and `stats_adjust` input contracts.
- `truncated` metadata on overview, campaign context, world and inventory reads.
- Image attribution (credit/source) for item and skill cards.
- Per-campaign `allowAnyImageHost` user setting (default off) lets the user
  disable the image host allowlist with a confirmation and persistent warning;
  private, loopback and link-local addresses remain blocked.
- Explicit `ROLEPLAY_ALLOW_INSECURE_WILDCARD` opt-in for unauthenticated
  wildcard binds.
- Indexes for media references and incoming faction relations.
- Page-level UI tests and full-source coverage includes for every package;
  `pnpm test:coverage` now measures the real source surface.
- `truncated` metadata on event pages and long read-model text previews.
- Indexes for campaign relationship lists, media storage keys, stat range checks
  and case-insensitive status/type/rarity filters.
- ADR 0018 records the audit hardening decisions.
- ADR 0019 records partial stat updates, bounded text, media error propagation
  and installer safety decisions.
- `ROLEPLAY_IMAGE_ALLOWED_HOSTS` (agent remote-image destination allowlist) and
  `ROLEPLAY_TRUST_PROXY_HOPS` (trusted proxy chain length) configuration.
- ADRs 0020–0023 record media parser/quota, auth/proxy, image egress/PC guard and
  self-hosted docs decisions.

### Changed

- Rewrote the root README as a user-facing product guide and updated the
  Spanish translation to match; developer commands moved into a collapsible
  reference.
- The OpenAPI document now lists the origin-rejection and rate-limit responses
  for `DELETE /api/session`, matching the global middleware.
- Concurrent turn and domain deltas are serialized per campaign; malformed
  pagination cursors return `400` instead of silently restarting at page one.
- Image downloads now have a total wall-clock deadline covering DNS, redirects
  and transfer; reused media rows repair missing variants.
- Media pruning now locks references, skips recent rows and never removes a
  concurrent upload's directory. Directory deletion is serialized per content
  key and re-checked after the database transaction.
- The campaign layout uses a lightweight shell and the overview returns character
  summaries plus a section preview.
- Roleplay agent file reads are scoped to `data/imports/**`; other filesystem and
  network tools require approval.
- Import reads use `O_NOFOLLOW`, and the HTTP server drains before the database
  closes.
- The web app composition is split into security, error, route and type modules;
  route registration is split by responsibility and the settings page composes
  smaller theme, sidebar and connection components.
- UI API list helpers share one query-string builder.
- `stats_define` treats omitted range/default/order fields as “keep the current
  value” and defaults them only when creating a definition.
- Long read-model text is previewed with explicit truncation markers while
  detail and update paths keep the full text.
- Media database failures propagate as retryable server errors instead of being
  converted to `400` responses with raw SQL text.
- The HTTP rate limiter sweeps and trims buckets in batches instead of scanning
  the whole map for every new client.
- The OpenCode installer preserves config permissions and symlinks and restores
  removed paths when a later step fails.
- Search filters escape LIKE metacharacters and treat character/item status,
  type and rarity filters case-insensitively.
- Campaign resolution selects only reference columns; detail, shell and context
  reads fetch the fields they consume instead of long story text on every write.
- Open Graph page parsing is a bounded linear tag scan instead of whole-document
  regexes; a 1 MB hostile page no longer blocks the event loop.
- A configured `ROLEPLAY_API_TOKEN` must be at least 32 characters. Failed token
  comparisons share one 10/minute budget across every token-bearing route; a
  correct token is never blocked and resets the budget.
- Trusted-proxy rate-limit identity uses the address appended by the proxy
  (`ROLEPLAY_TRUST_PROXY_HOPS`, default 1) rather than the leftmost
  client-supplied `X-Forwarded-For` entry.
- Agent remote images require `ROLEPLAY_IMAGE_ALLOWED_HOSTS` by default; empty
  denies remote fetches unless the campaign's user-only `allowAnyImageHost`
  setting is enabled. The OpenCode Roleplay agent asks before
  `image_attach`/`image_remove`.
- `autoImagesEnabled` and `allowAnyImageHost` are user-only settings;
  `campaign_update` cannot change either. Characters gain a sticky
  `agent_images_blocked` guard so an agent cannot attach/remove a PC portrait
  after a role change.
- `/api/docs` serves a pinned local Scalar bundle with a per-response nonce; the
  CDN and script `'unsafe-inline'` were removed from its CSP.
- `PATCH /api/campaigns/:campaign/settings` accepts partial image-setting
  updates; the agent-facing `campaign_update` still cannot change either image
  policy gate.

### Fixed

- Malformed image URLs and redirect locations now fail with the actionable image
  download validation errors instead of leaking a raw `Invalid URL` parser error.
- Lost updates from concurrent stats, inventory, skill, relationship and faction
  deltas, including concurrent partial theme updates.
- Explicit `null` per-character stat maxima now clear the cap, and `stats_set`
  and `turn_commit` share the same clamp/validation order.
- Character and campaign long-text fields (and relationship notes) can be
  cleared with `null` as the service layer already supported.
- Media directory deletion no longer runs inside database transactions, and
  prune grace no longer depends on filesystem timestamps being in the past.
- Bulk character detail reads no longer report truncation when a collection is
  exactly at its cap; demo seeding queries the slug directly instead of the
  bounded campaign list.
- Empty faction turn changes, world-section key collisions and campaign slug
  races now fail with validation/conflict errors instead of silent no-ops or 500s.
- `If-None-Match` accepts weak validators and lists; recent events have a stable
  id tiebreak; `coalesce` no longer defeats the event search index.
- UI token errors surface the server message (`429`/`403`) instead of always
  saying the token is invalid.
- Settings preset/preview labels and the GIF upload accept list are localized and
  aligned with server support.
- A quota-rejected media upload now removes its content-addressed variants while
  holding the storage-key lock instead of leaving orphan files on disk.
- The OpenCode enforcer now scopes detection to the configured Roleplay agent
  and exact tool names. Build/Plan sessions no longer trigger reminders or the
  roleplay context addendum from roleplay words in files or tool inputs.
- Added the enforcer `agentName` option and synthetic V1/V2 message-shape
  fixtures covering build, roleplay and legacy sessions.
- Tailwind utilities retain link colors, underlines and status border colors
  instead of being overridden by unlayered global CSS.
- Missing `/assets/*` requests return 404 instead of cached SPA HTML; SPA HTML is
  always `no-cache`.
- Media pruning no longer races in-flight uploads; stat definitions serialize
  range changes with campaign writes.
- Malformed JSONC is rejected by the OpenCode installer instead of being rewritten.
- The OpenCode installer now verifies that `service.json` points to a live
  OpenCode service, names the TUI that keeps restarting it, and ignores stale or
  zombie PIDs instead of treating any live PID as OpenCode running.
- Database lock/statement timeouts return a retryable service error; graceful
  shutdown has a deadline and crashes exit non-zero.
- Negative stat ranges render correct bars and ARIA values; oversized/null
  session bodies return `400`; image uploads allow a longer client timeout.
- The home skip-link target is focusable, portrait placeholder gradients use
  unique React IDs, and the duplicated reduced-motion CSS block is gone.
- The Spanish README documents the architecture, current scripts and the
  `data/imports/**` agent scope.
- Media prune counts each removed row once and uploads re-check the row before
  attaching it, so a prune cannot surface as an FK error.
- Reusing content-addressed media fills missing attribution instead of dropping
  the second caller's credit.
- Config and session tokens are trimmed/length-bounded, token comparison uses
  fixed-size digests, and cross-origin session deletion is rejected.
- Faction member status is announced to screen readers, truncated collection
  labels are localized, storage access failures no longer break language
  switching, and item/skill thumbnail variants are used.
- The installer no longer replaces a symlinked config or resets its permissions,
  and package test scripts no longer pass with zero tests.

## [0.1.0] - 2026-12-10

### Added

- Campaign memory MCP server with 40 tools over stdio and stateless Streamable
  HTTP.
- PostgreSQL/Drizzle schema, migrations, atomic `turn_commit`, curated scene
  events, factions, relationships, freeform stats, skills, items, inventory,
  world state and in-world time.
- React campaign codex with overview, character/item/skill/faction sheets,
  timeline, world sections, theme editor and English/Spanish UI.
- Media pipeline with `sharp` variants, uploads, agent-assisted image
  attachments, global quota and pruning.
- Transcript import prompt and the `roleplay-import` OpenCode skill.
- Scoped OpenCode Roleplay agent, dry-run-first installer and optional
  persistence enforcer plugin.

### Changed

- OpenCode uses local stdio by default; remote HTTP remains documented as an
  alternative.
- The optional enforcer plugin is installed through auto-discovery only.
- Documentation is organized under `docs/` with append-only ADRs.

### Fixed

- The enforcer plugin no longer blocks OpenCode startup: setup is non-blocking
  and every OpenCode call is bounded by a timeout.
- The enforcer plugin guards malformed events and missing `system` arrays and
  cleans up its hook and event stream.
- The OpenCode installer detects a running service from the state file/PID
  instead of invoking the OpenCode CLI, and reports stale URLs as stopped.
- The installer copies the plugin runtime module, preserves JSONC comments and
  secrets, and rolls back file copies on failure.

### Security

- Optional API token for API reads, media and `/mcp`, plus an HttpOnly session
  cookie for the browser.
- Host and mutation-origin allowlists, CSP, request IDs and redacted logs.
- SSRF-safe image downloads with DNS pinning, private-address blocking and
  raster-only re-encoding.
- In-memory rate limits, 2 MB JSON / 25 MB upload / 20 MB image caps and a
  512 MB global media quota.
- Database integrity checks and bounded, paginated reads for large collections.

### Documentation

- Architecture, API, MCP tools, importing, theming, operations and OpenCode
  integration guides.
- MIT license, contributor guide, code of conduct, security policy, issue/PR
  templates, agent instructions and Dependabot/CodeQL configuration.
- Spanish README moved under `translations/es/`.

[Unreleased]: https://github.com/HazielMagallanes/RoleplayMCP/compare/v0.5.2...HEAD
[0.5.2]: https://github.com/HazielMagallanes/RoleplayMCP/releases/tag/v0.5.2
[0.5.1]: https://github.com/HazielMagallanes/RoleplayMCP/releases/tag/v0.5.1
[0.5.0]: https://github.com/HazielMagallanes/RoleplayMCP/releases/tag/v0.5.0
[0.4.0]: https://github.com/HazielMagallanes/RoleplayMCP/releases/tag/v0.4.0
[0.3.0]: https://github.com/HazielMagallanes/RoleplayMCP/releases/tag/v0.3.0
[0.2.0]: https://github.com/HazielMagallanes/RoleplayMCP/releases/tag/v0.2.0
[0.1.0]: https://github.com/HazielMagallanes/RoleplayMCP/releases/tag/v0.1.0
