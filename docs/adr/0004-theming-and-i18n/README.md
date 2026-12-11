# 0004 — Per-campaign theming and EN/ES UI

- **Status:** Accepted
- **Date:** 2026-12-08
- **Contrast note:** ADR 0008 raised accent and muted text to 4.5:1 against
  every surface; the 3:1 accent rule below is historical.

## Context

The campaign codex should feel like the campaign, not a generic dashboard. A
single hardcoded "dark fantasy" theme would fit some settings poorly, and the
developer wants a language menu. Campaign content itself is written in whatever
language the players use.

## Decision

- Store a palette per campaign (`campaigns.theme`) with presets (arcane, ember,
  verdant, astral, frost, sanguine) plus custom colors, fonts and texture.
- Apply it as CSS variables at the campaign layout; self-host fonts to avoid
  external requests.
- Validate text/background ≥ 4.5:1 and accent/background ≥ 3:1 server-side and in
  the Settings editor.
- Expose the same schema through MCP `campaign_set_theme` so the agent can adapt
  the mood deliberately.
- All UI chrome uses i18next with EN/ES resources and a persisted language menu;
  campaign prose is never auto-translated. A test enforces key-tree parity.

## Consequences

- Campaigns can look distinct without a theme build step.
- Inaccessible custom palettes are rejected with a clear reason.
- Adding a third language is a resource file plus a menu entry, not a refactor.
