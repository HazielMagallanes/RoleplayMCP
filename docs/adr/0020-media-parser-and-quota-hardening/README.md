# 0020 — Media parser and quota hardening

- **Status:** Accepted
- **Date:** 2026-12-13
- **Partially supersedes:** [0016](../0016-media-prune-grace-and-locking/README.md) for quota-failure cleanup

## Context

A security audit found two media defects:

1. `extractImageFromPage()` ran two greedy `[^>]+` regexes over up to 1 MB of
   attacker HTML on the main thread. A page of repeated `<meta` tags forced
   quadratic backtracking; the fetch deadline does not cover CPU time.
2. `persistImage()` wrote the three WebP variants before checking the global
   512 MB quota. A quota-rejected upload rolled back the database row but left
   the files, so rejected attempts grew disk usage beyond the documented cap.
   ADR 0016 removed catch-block deletion before the per-storage-key lock existed.

## Decision

- Replace the regexes with a single linear tag scanner: bounded meta-tag count
  and tag length, `indexOf`-based tag discovery, and attribute parsing on the
  bounded tag substring. Keep the existing 1 MB fetch cap and URL validation.
- Wrap the new-row write + quota check + insert in a `try/catch`. On failure,
  remove the content-addressed directory while holding the per-storage-key
  advisory lock and after confirming no row references that key. A concurrent
  same-content winner cannot lose files because that lock serializes the write.
- Keep the quota check after the disk writes (to avoid holding the quota lock
  during I/O), but make failure cleanup durable.

## Consequences

- One 1 MB adversarial page costs milliseconds instead of minutes.
- Rejected uploads leave no variants or content directory.
- The quota lock still covers only the sum and insert; slow I/O remains outside
  it. Media prune remains the maintenance path for historical orphans.

## Alternatives considered

- Running extraction in a worker: stronger isolation but adds a worker pool and
  still needs a parser limit; the linear scanner is smaller.
- Checking quota before writes and holding the quota lock through I/O: simpler
  ordering, but serializes unrelated uploads during slow disk work.
- Keeping catch-block deletion without the key lock: rejected in ADR 0016
  because a loser could delete a winner's files.
