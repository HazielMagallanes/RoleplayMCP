# Translations

English is the canonical language for RoleplayMCP documentation. Translations
are welcome and live in this directory.

## Current translations

| Language            | Code | File                      | Status  |
| ------------------- | ---- | ------------------------- | ------- |
| English (canonical) | `en` | [README.md](../README.md) | source  |
| Spanish             | `es` | [README.md](es/README.md) | current |

## Layout

- `translations/<language-code>/README.md` — translated root README.
- `translations/<language-code>/docs/<path>.md` — optional translated docs,
  mirroring the canonical `docs/` tree.
- Keep the same relative structure so links stay predictable.

Use ISO 639-1 codes (`es`, `pt`, `fr`). Add a region suffix only when needed
(`pt-BR`, `zh-CN`).

## Adding a language

1. Copy `README.md` to `translations/<code>/README.md`.
2. Translate the prose, but keep commands, code blocks, environment variables,
   file paths, API endpoints, tool names and product names unchanged.
3. Fix relative links: from `translations/<code>/`, root files are `../../` and
   canonical docs are `../../docs/...`.
4. Add the language to the table above and to the language selector in the root
   README.
5. Run `pnpm format:check`.
6. Open a pull request. Native-speaker review is welcome but not required.

## Keeping translations current

- Change the English source first, then update the translation in the same pull
  request when practical.
- If a translation is behind, add a note at the top of the translated file and
  open a follow-up issue.
- Do not silently diverge from the English source.

## What is not translated here

- React UI locales live in `packages/ui/src/i18n/` because they are runtime
  assets. Keep locale files in key parity with `en.json`, and update
  `SUPPORTED_LANGUAGES` and the language detector when adding a UI language.
- `CHANGELOG.md`, `LICENSE`, code comments and commit messages stay in English.
- Do not translate the MIT license text.

## Review checklist

- [ ] Links resolve from the translated file location.
- [ ] Commands, environment variables, paths and API names are unchanged.
- [ ] The translation matches the current English README.
- [ ] The root README and the table above link to the translation.
