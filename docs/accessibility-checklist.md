# Manual accessibility release checklist

Automated axe checks in `packages/ui/e2e/accessibility.spec.ts` and
`smoke.spec.ts` cover composed pages in English and Spanish, the open mobile
navigation and a light-theme settings state. They cannot prove WCAG 2.2 AA
conformance. Before a release that changes UI behavior, complete this checklist
on a desktop browser and a narrow viewport.

## Keyboard only

- [ ] Tab from page load reaches the skip link first; activating it focuses
      `main`.
- [ ] Mobile navigation can be opened, traversed and closed without a pointer;
      focus is not trapped behind the closed drawer (`inert`/`aria-hidden`).
- [ ] Language and campaign selectors, catalogue filters, “Show more” and
      timeline controls are reachable in visual order.
- [ ] Character/faction sheets, settings, theme controls, token entry and
      upload/remove image controls are operable without a pointer.
- [ ] Item and skill cards open their detail dialog from the keyboard; Escape,
      backdrop click and Close dismiss it and restore focus to the card.
- [ ] Focus rings remain visible on every button, link, input and select in
      both themes.
- [ ] No keyboard trap exists in dialogs, menus or the token unlock screen.

## Zoom, reflow and contrast

- [ ] At 200% browser zoom at 1280px width, no primary action or text is clipped
      or requires two-dimensional scrolling.
- [ ] At 320px CSS width, navigation, catalogue cards and settings reflow without
      overlap.
- [ ] Default and custom campaign palettes pass the contrast warning in the
      theme editor; light/parchment and dark presets are spot-checked on real
      pages.
- [ ] Focus indicators and selection states remain distinguishable at high
      contrast / forced-colors mode.

## Screen reader smoke pass

- [ ] With a screen reader (NVDA, VoiceOver or Orca), the overview announces one
      `h1`, named `main`/`nav` landmarks and meaningful link names.
- [ ] The token gate announces its label, first focus and error alert, then
      moves to the codex after unlock.
- [ ] Catalogue filter changes and “Show more” do not lose context; loading and
      truncation status messages are announced politely.
- [ ] The image upload and remove flow announces success and error messages, and
      image alternatives/placeholders have meaningful names.

## Recording results

Note the browser, screen reader, date, tested commit and any exception with an
issue link in the release pull request. Exceptions need an owner and a target
release; do not silently waive serious or critical axe violations.
