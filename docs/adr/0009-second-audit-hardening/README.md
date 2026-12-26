# 0009 — Second audit hardening: bounded reads, canonical retries and media maintenance

- **Status:** Partially superseded by 0038
- **Date:** 2026-12-08

## Context

A second audit of the HTTP/MCP/data paths found no critical or high issues, but
confirmed several medium correctness and scaling gaps: turn retry fingerprints
depended on the campaign reference, the key-NPC join could duplicate NPCs when a
PC had multiple relationship kinds, stat bounds were inconsistent with the
database integer range, partial relationship and theme updates could reset or
target the wrong data, several read paths returned unbounded child collections,
and media pruning could keep partial rows or race an in-flight upload.

## Decision

- **Canonical turn retries:** the session/payload fingerprint excludes the
  campaign reference and `clientTurnId`, and includes a 64 KB serialized-change
  cap. Campaign identity remains enforced by the resolved campaign ID in the
  unique key.
- **Relationship semantics:** `relationship_set` can omit `kind` to update the
  single existing edge; multiple kinds require an explicit kind. Relationship
  lists use `limit`/`cursor`.
- **Stat safety:** stat values, bounds and per-character maxima are limited to
  ±1,000,000, turn commits re-check the definition range after clamping, and
  shrinking a definition repairs per-character maxima.
- **World sections:** updating content without an icon preserves the existing
  icon; callers pass `id` or `key` when renaming.
- **Bounded reads:** relationship lists are paginated; faction/character detail
  collections, world sections and campaign lists have explicit caps.
- **Media maintenance:** pruning requires every variant, repairs rows with
  missing files and only removes unknown directories after a one-hour grace
  period so concurrent uploads are not deleted. Inventory has a database check
  and turn commits enforce the same 1,000,000 cap as `inventory_add`.
- **HTTP contract:** service `ZodError` is a `400 BAD_REQUEST`; manual API errors
  include `requestId`; API responses are `no-store`; hashed assets are immutable;
  the OpenAPI document includes authentication, rate-limit and media-type
  responses.
- **Curated event retries:** `event_record` accepts `clientEventId` and reuses the
  existing event on retry.
- **Theme updates:** partial custom palettes merge with the campaign's current
  palette instead of `DEFAULT_THEME`.
- **Configuration:** allowed hosts/origins are normalized, a specific
  non-loopback bind requires `ROLEPLAY_API_TOKEN`, and `X-Forwarded-Proto:
https` marks the session cookie `Secure`.
- **Client/UI/CI:** the enforcer recognizes all state-changing tools, detail
  sheets show lore/description/former status, the theme color follows the
  palette, test dependencies are digest-pinned and CI audits production
  dependencies.

## Consequences

- Retries are stable across campaign slug/name/id references.
- A campaign with many relationships or members cannot produce an unbounded
  response; some detail sheets intentionally show the most recent 200–500 rows.
- Operators must set `ROLEPLAY_API_TOKEN` before binding a specific non-loopback
  host. Wildcard container binds keep the existing Compose loopback publish.
- Media pruning is safe to run while the server is accepting uploads, but
  unknown directories younger than one hour are left for a later run.
