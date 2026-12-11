# 0016 — Media prune grace period and reference locking

- **Status:** Accepted
- **Date:** 2026-12-10
- **Partially supersedes:** [0014](../0014-media-fetch-deadlines-and-reference-safety/README.md)

## Context

ADR 0014 stated that unreferenced-media pruning participates in the
media-reference lock, but the maintenance command selected and deleted rows
without that lock. It also deleted rows immediately, including a media row
inserted by an upload whose entity reference had not been attached yet. A failed
upload could remove a directory that a concurrent upload of the same content was
about to reference.

## Decision

- `pruneOrphanedMedia` takes `lockMediaReferences` in a transaction, selects
  orphan rows and missing-variant rows under that lock, and deletes the database
  rows before removing files outside the transaction.
- Rows created within the grace period (one hour by default) are never deleted,
  even when currently unreferenced. This protects the insert-then-attach window.
- Unknown directories keep the existing one-hour mtime grace.
- Failed uploads no longer delete a content-addressed directory in a catch
  block. Incomplete writes are cleaned by prune after the grace period, so a
  loser cannot remove a winner's files.

## Consequences

- Prune is safe to run while the server accepts uploads.
- Old partial writes remain on disk until a later prune run.
- Reference assignment/removal remains serialized with pruning via the same
  advisory lock.
