# 0015 — Read-model granularity for the campaign shell and overview

- **Status:** Accepted
- **Date:** 2026-12-10

## Context

The campaign layout requested the full `CampaignDetail` document for every
page, including description and rolling story fields it never rendered. The
overview endpoint reused the agent context loader, which returns full character
sheets and every world section; the UI only renders character cards and a short
section preview. Row caps did not bound response bytes once long Markdown fields
were included.

## Decision

- `GET /api/campaigns/:campaign/meta` returns `CampaignShell`: summary fields
  plus the theme, without description or story.
- `GET /api/campaigns/:campaign` returns a card-oriented overview:
  `characterSummarySchema` entries, a three-section world preview and a shortened
  recent-event list.
- The overview carries an additive `truncated: string[]` when the section
  preview or PC list was shortened.
- MCP `campaign_context` keeps returning full PC sheets and all bounded world
  sections because agents need that depth.
- Detail sheets continue to use `truncated` metadata; the UI renders a notice
  instead of silently dropping capped collections.

## Consequences

- Normal navigation no longer downloads long campaign prose on every route.
- The home page response is proportional to the cards it renders.
- Agents retain the full context path and must consult `truncated` when depth
  matters.
- New overview consumers use the summary contract, not `characterDetailSchema`.
