# 0013 — API cursor errors, bounded-read metadata and campaign shell

- **Status:** Accepted
- **Date:** 2026-12-10

## Context

Malformed pagination cursors were treated as “no cursor”, so a client could
silently receive page one again. Detail responses silently truncated child
collections at 200/500/5,000 rows, and the campaign overview endpoint was used
as a shell on every page even though the layout only needs campaign metadata.
The UI also cast JSON responses to TypeScript types without checking the
contract.

## Decision

- A cursor that is present but cannot be decoded is a `400 BAD_REQUEST` with
  `"Invalid cursor."`; an absent cursor still means page one.
- Importance-sorted faction lists get a keyset cursor over
  `(importance, influence, name, id)` instead of returning `null`.
- The campaign shell uses `GET /api/campaigns/:campaign/meta`, returning only
  `CampaignDetail`; the existing overview endpoint remains for the overview page.
- Detail responses may include an additive `truncated: string[]` naming child
  collections that hit a server cap. Omitted means complete within the current
  caps.
- The generated OpenAPI document is built once after route registration and
  cached for the process.
- UI API helpers validate responses with the shared Zod schemas; an invalid
  payload is a client-visible error rather than an unchecked cast.

## Consequences

- Clients must handle a `400` for bad cursors instead of retrying page one.
- Agents and the UI can distinguish complete detail sheets from capped ones.
- Navigation no longer downloads the full campaign context on every page.
- Contract drift between server and UI fails loudly in the UI.
- The OpenAPI document must be rebuilt only when routes change, which happens at
  startup.
