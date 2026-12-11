# 0012 — Serialized campaign writes and atomic deltas

- **Status:** Accepted
- **Date:** 2026-12-10

## Context

Turn commits and domain tools apply deltas (stats, inventory, skills,
relationships, faction standing/influence) with read-modify-write logic at the
default PostgreSQL isolation level. Two concurrent sessions could read the same
row and overwrite each other's delta, losing state. The audit also found that
`stats_adjust`, `assign_skill` and `inventory_add` read outside their write
transaction.

## Decision

- Every transaction that applies a delta takes a `FOR UPDATE` row lock on its
  campaign before reading the current values.
- Turn commits lock the campaign before resolving participants and changes, then
  keep the transaction scoped to the writes.
- Absolute domain setters that touch turn-managed fields
  (`relationship_set`, `faction_*`, `stats_set`) take the same lock so ordering
  against a turn delta is well defined.
- Deltas remain clamped by the existing domain rules; a lock does not replace
  validation or database checks.
- Media reference maintenance uses a separate advisory lock (see ADR 0014) so
  it does not serialize unrelated campaign writes.
- Concurrency tests use two database handles and assert that competing deltas
  add up, including inventory inserts, skill mastery, reputation and
  relationship affinity.

## Consequences

- Writes are serialized per campaign, not globally; different campaigns still
  write concurrently. Local/small-group workloads keep good throughput.
- A long turn transaction can block other writers in the same campaign; callers
  should keep turn changes focused (the existing 200-change/64 KB caps apply).
- Absolute sets remain last-write-wins, but now participate in the same lock
  order as deltas.
- Future delta operations must use `lockCampaign` in their transaction.
