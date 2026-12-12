# 0018 — Audit hardening: nullable updates, serialized theme writes and media key locking

- **Status:** Accepted
- **Date:** 2026-12-12

## Context

A code-quality audit found several small correctness and reliability gaps:

- partial theme updates read and wrote the campaign theme outside a transaction,
  so concurrent PATCHes could drop fields;
- an explicit `null` per-character stat maximum did not clear the cap when the
  same change raised the value, and the `stats_set` validation had drifted from
  `turn_commit`;
- character and campaign long-text update schemas rejected `null` even though
  the services supported clearing those fields;
- media directory deletion ran inside database transactions, and prune could
  remove a directory while an identical upload was writing the same content;
- the media-prune test depended on filesystem timestamps being in the past;
- coverage thresholds only measured files imported by tests, leaving most UI
  pages unmeasured.

At the same time, the audit confirmed that stricter validations, security
boundaries and database constraints were otherwise sound.

## Decision

- **Theme updates:** `setCampaignTheme` runs in a transaction, takes
  `lockCampaign` before reading and merging the palette, and writes inside the
  same transaction.
- **Stat maxima:** `undefined` means “keep the current maximum”; `null` means
  “clear the per-character cap”. Both `stats_set` and `turn_commit` use the same
  clamp and validation order, and reject a maximum below the requested value.
- **Nullable text:** shared long-text update fields accept `null`; services store
  it as SQL `NULL`. Relationship notes follow the same rule.
- **Media maintenance:** directory deletion happens after the database
  transaction. Per-storage-key advisory locks serialize file writes for a given
  content hash with prune/reference deletion, and removal re-checks that no
  `media` row uses the storage key.
- **Prune grace:** a non-positive grace period disables timestamp arithmetic
  entirely, so future filesystem or database timestamps cannot keep an orphan
  when grace is zero.
- **Coverage:** every package includes its source tree in coverage (excluding
  process entry points and demo/CLI modules), the UI has page-level tests, and
  thresholds reflect the full measured tree rather than only imported files.
- **Structure:** web routes are split by responsibility and the settings page is
  composed from smaller components; the UI API client uses one query builder.

## Consequences

- Concurrent partial theme edits merge instead of losing fields.
- Clearing a stat cap can raise the value in the same operation.
- API clients can clear long-text fields with `null`.
- Media prune and upload of the same content cannot delete each other’s files.
- `pnpm test:coverage` now reports the real source surface; thresholds are lower
  in absolute terms because they include previously unmeasured files.
- New route and settings modules must keep the registration order used by
  `registerRoutes`.

## Alternatives considered

- Serializing all media writes under the global media-reference lock: rejected
  because slow disk I/O would block unrelated campaigns and uploads.
- Keeping the previous coverage configuration: rejected because it hid untested
  UI pages behind a passing threshold.
