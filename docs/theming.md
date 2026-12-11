# Theming

Each campaign stores a palette in `campaigns.theme` (JSONB). The UI applies it as
CSS variables; the same schema is used by the MCP `campaign_set_theme` tool and
the Settings editor.

The default is **Slate**: neutral charcoal surfaces, a muted steel accent,
Fraunces headings and no texture. It is deliberately flatter than the original
Arcane theme. Existing campaigns still on Arcane are migrated to Slate by a
one-time data migration; other presets and custom palettes are untouched.

## Palette fields

| Field                               | Meaning                                                                                       |
| ----------------------------------- | --------------------------------------------------------------------------------------------- |
| `preset`                            | `slate`, `arcane`, `ember`, `verdant`, `astral`, `frost`, `sanguine`, `parchment` or `custom` |
| `mode`                              | `dark` or `light`; switching mode applies the Slate/Parchment default palette                 |
| `accent`                            | primary accent (muted steel by default)                                                       |
| `background`, `surface`, `elevated` | page and card surfaces                                                                        |
| `text`, `muted`, `border`           | text hierarchy and borders                                                                    |
| `displayFont`                       | `cinzel`, `fraunces` or `spectral`                                                            |
| `bodyFont`                          | `inter` or `source-sans`                                                                      |
| `texture`                           | `none`, `noise` or `parchment`                                                                |

Colors are `#rrggbb`. Fonts are bundled locally (`@fontsource`); no external font
requests. **Parchment** is the built-in light preset; the other presets are dark.

## Accessibility

The server rejects palettes where text, muted text or accent text is below
4.5:1 against any of `background`, `surface` or `elevated`. The primary button
foreground is selected automatically from dark/light for the accent, so custom
accents keep a readable button label. The Settings editor mirrors the same rules,
shows the first issue and disables saving until the palette passes. Use the
presets as a safe starting point.

## Agent themes

`campaign_set_theme` accepts a preset or custom fields. Partial custom palettes are
merged with the campaign's current colors, so changing only the accent does not
reset the rest of the palette. The server instructions
tell the agent to use it sparingly when the campaign's genre/mood calls for a
change, keeping contrast accessible. Example:

```jsonc
{
  "campaign": "the-ashen-crown",
  "theme": { "preset": "ember" },
}
```

## UI editor

Settings → Theme & palette: choose a preset, adjust colors with color pickers or
hex fields, choose fonts/texture, inspect the live preview, and save. The palette
is validated server-side; invalid custom colors return a 400 with the contrast
reason. The overview hero uses a flat surface; character, item, skill and faction
artwork keep their gradients. Selected navigation items use a tinted background
without a hard left bar.
