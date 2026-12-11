# 0006 — Slate default, flat overview hero and quieter navigation

- **Status:** Accepted
- **Date:** 2026-12-08

## Context

The original default theme, Arcane, leaned on decorative gradients, gold accents,
noise and a hard accent bar on the selected navigation item. Feedback was that
the campaign overview hero looked too "vibe coded". The character artwork
gradients were still wanted.

## Decision

- Add a `slate` preset: neutral charcoal surfaces, muted steel accent, Fraunces
  headings, Inter body text, no texture.
- Make Slate the default for new campaigns.
- Migrate campaigns still stored with `preset = "arcane"` to Slate with a
  one-time Drizzle data migration. Custom palettes and all other presets remain
  untouched.
- Give the overview hero a flat `card-flat` surface; remove the `hero-gradient`
  CSS entirely.
- Keep character/item/skill/faction artwork gradients and the faint page ambient
  glow.
- Remove the inset left bar from `.nav-link-active`; selected navigation keeps a
  tinted background and text color.

## Consequences

- The codex feels calmer by default without losing the dark campaign atmosphere.
- Existing Arcane campaigns change appearance once; they can still choose Arcane
  again in Settings.
- Character artwork remains the primary place for expressive gradients.
- Theme schema defaults and the CSS `:root` fallback both match Slate to avoid a
  flash of the old palette before a campaign loads.
