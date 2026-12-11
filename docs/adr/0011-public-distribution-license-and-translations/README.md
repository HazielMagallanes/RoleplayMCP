# 0011 — Public distribution, MIT license and documentation translations

- **Status:** Accepted
- **Date:** 2026-12-10

## Context

RoleplayMCP is being prepared for a public GitHub v1. Each user clones and runs
everything locally. The repository already has a bilingual README, but it has no
license, contributor policy or translation layout. Public distribution needs an
explicit license, a predictable place for translations and the standard
community/security files that GitHub surfaces to contributors.

## Decision

- License the project under **MIT**, copyright 2026 Haziel Magallanes.
- Keep **English as the canonical documentation language**.
- Move the Spanish README to `translations/es/README.md`. Documentation
  translations live under `translations/<language-code>/` and mirror the
  canonical `docs/` tree when translated.
- Keep runtime UI locales in `packages/ui/src/i18n/`; they are application
  assets, not repository documentation.
- Add `CONTRIBUTING.md`, `CODE_OF_CONDUCT.md`, `SECURITY.md`, issue and pull
  request templates, `AGENTS.md` and `CHANGELOG.md`.
- Add Dependabot version updates and a CodeQL workflow.
- Add `license`, `author`, `repository`, `homepage` and `bugs` metadata to the
  package manifests, and include the license in the Docker runtime image.

## Consequences

- English README changes should trigger translation updates; stale translations
  must be marked instead of silently diverging.
- Relative links in translated files use `../../` prefixes for root, `docs/` and
  `integrations/` targets.
- Contributors license their contributions under MIT; no CLA is required.
- GitHub settings must be enabled after the first push: private vulnerability
  reporting, Dependabot alerts and security updates, branch protection for
  `main`, and CodeQL as a required check.
- Translations can lag behind features; the `translations/README.md` guide
  defines the update and review expectations.
