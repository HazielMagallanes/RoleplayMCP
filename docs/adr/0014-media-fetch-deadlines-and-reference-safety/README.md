# 0014 — Media fetch deadlines and reference safety

- **Status:** Partially superseded by [0016](../0016-media-prune-grace-and-locking/README.md)
- **Date:** 2026-12-10

## Context

Image downloads enforced a 12-second socket-inactivity timeout and per-response
byte caps, but a slow-drip server could keep a request alive far longer than the
intended budget. Media rows could also be reused after a variant file was
removed, import paths were checked with `realpath` before a separate read, and
entity image assignment could race an unreferenced-media prune.

## Decision

- Each image download has one total wall-clock deadline covering DNS, redirects
  and body transfer (20 seconds by default); the deadline is carried across
  redirects and checked in the response data handler.
- DNS resolution is bounded by the same deadline.
- Reused media rows verify that every variant file exists; missing files are
  rewritten from the already-processed variants.
- Import files are opened with `O_NOFOLLOW` after the realpath containment check
  and read from the opened handle.
- Entity image assignment/removal and unreferenced-media pruning take a
  transaction-scoped media-reference lock, and prune checks happen in the same
  transaction as the entity update.
- SSRF validation (HTTPS only, public addresses, DNS pinning, redirect
  revalidation) is unchanged.

## Consequences

- A malicious or broken image host can no longer hold a tool call indefinitely
  through slow drips.
- Re-uploading a known image repairs missing variants instead of serving broken
  URLs.
- Media assignment and pruning are serialized, at the cost of a short global
  lock for image-reference changes; uploads remain governed by the existing
  quota lock.
- Symlink swaps cannot bypass the import-directory boundary during the read.
