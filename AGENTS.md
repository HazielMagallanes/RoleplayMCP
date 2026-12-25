# Agent Instructions

These instructions apply to AI coding agents working in this repository. Read
[`CONTRIBUTING.md`](CONTRIBUTING.md) for the human contributor guide and
[`docs/architecture.md`](docs/architecture.md) for the system design. If a
user-level `AGENTS.md` exists, follow both; repository-specific rules take
precedence for this repository.

## Project map

- `packages/contracts` — Zod schemas and shared types.
- `packages/core` — database, services, resolvers, media pipeline and seed data.
- `packages/mcp` — MCP tools, prompts and server instructions.
- `packages/web` — Hono API, OpenAPI, media routes, HTTP MCP and static UI.
- `packages/ui` — React codex, theming and UI locales.
- `packages/desktop` — Tauri 2 desktop app shell, sidecar lifecycle and packaging.
- `integrations/opencode` — global Roleplay agent, import skill and optional
  persistence enforcer plugin.
- `scripts` — smoke tests and the OpenCode installer.
- `docs` — architecture, API, operations and append-only ADRs.

## Commands

```bash
pnpm install
pnpm bootstrap          # starts PostgreSQL and applies migrations
pnpm seed:demo          # optional demo campaign
pnpm dev                # web API + Vite UI
pnpm desktop:build      # cargo release build of the Tauri app (after pnpm build)
pnpm desktop:test       # Rust desktop unit tests
pnpm check              # format, lint, typecheck, tests and build
pnpm test:e2e           # Playwright smoke tests
pnpm db:generate        # after a schema change
pnpm db:migrate
```

Targeted suites:

```bash
pnpm --filter @roleplay/core test
pnpm --filter @roleplay/mcp test
pnpm --filter @roleplay/web test
pnpm --filter @roleplay/ui test
pnpm test:installer
pnpm --filter roleplay-enforcer test
pnpm test:suites                    # root contract, integrity, reliability, risk budgets
pnpm test:suites tests/contract     # one suite folder
```

Core, MCP, web and root suites use Testcontainers; Docker must be running. Root
suite ownership, isolation rules and the critical-behavior map are documented in
[`docs/testing.md`](docs/testing.md). The e2e suite builds the app and owns an
isolated PostgreSQL fixture and web server; it does not use the demo database.

## Non-negotiables

- Use **pnpm**, never npm or yarn. Do not hand-edit `pnpm-lock.yaml`.
- Write a failing test first for new behavior and bug fixes (TDD).
- Keep TypeScript strict and type-safe. Do not introduce `any`.
- Validate input at boundaries with Zod; use parameterized queries or the ORM.
- Do not commit `.env`, `data/`, campaign content, secrets, `dist/`,
  `node_modules/`, Playwright reports or test results.
- Do not edit generated migrations or snapshots by hand. Change the schema and
  run `pnpm db:generate`.
- Do not log campaign prose, tokens, personal data or database parameters.
- Update the affected docs, ADRs, `CHANGELOG.md` and translations with the code.
- ADRs are append-only. Add a new ADR instead of rewriting an old decision.
- Do not commit or push without explicit approval from the user.

## Workflow

1. Read the relevant docs and ADRs before changing behavior.
2. Add or update a test that fails for the intended reason.
3. Implement the smallest focused change.
4. Run the targeted suite, then `pnpm check`.
5. For UI or API behavior changes, run `pnpm test:e2e`.
6. Update `CHANGELOG.md` under `[Unreleased]` for user-visible changes.
7. If the change is significant, add an ADR under `docs/adr/`.
8. Leave the working tree free of generated or temporary artifacts.

## OpenCode integration safety

The OpenCode integration is installed into the user's real home directory. Be
especially careful:

- Never modify `~/.config/opencode`, `~/.local/state/opencode` or the user's
  installed Roleplay agent/plugin.
- Never run `pnpm opencode:install --apply` unless the user explicitly asks and
  has stopped OpenCode and its background service.
- Test the installer with temporary `--config-dir` and `--state-dir` paths.
- The installer must never invoke the `opencode` CLI; it may only inspect the
  state file and PID.
- Keep the enforcer plugin non-blocking: setup must not await the event stream,
  and every OpenCode call must have a timeout.
- Use auto-discovery only for the plugin; never add a duplicate `plugins` entry.

## Translations

- English is canonical. Documentation translations live under
  `translations/<language-code>/`; see [`translations/README.md`](translations/README.md).
- Do not add root-level `README.<code>.md` files.
- Keep commands, environment variables, paths, API names and tool names
  unchanged in translations.
- React UI locales stay in `packages/ui/src/i18n/` and must keep key parity with
  `en.json`.

## Security

- Treat all input as untrusted and enforce authorization/object access.
- Do not weaken TLS, SSRF, Host/Origin, rate-limit or media checks.
- Changes touching authentication, authorization, personal data, media fetching
  or the OpenCode installer require an explicit security review note in the PR.
- Report vulnerabilities privately per [`SECURITY.md`](SECURITY.md); never in a
  public issue.

## Commits and pull requests

- Use Conventional Commits: `feat`, `fix`, `docs`, `refactor`, `test`, `chore`,
  `perf`, `build`, `ci`, `style`.
- Keep commits focused and describe the why in the body for non-trivial changes.
- Include tests, docs, changelog and translation updates in the same pull request.
- Do not use `--no-verify` or bypass hooks.

## Done checklist

- [ ] Tests were written first and pass.
- [ ] `pnpm check` passes.
- [ ] `pnpm test:e2e` passes when UI/API behavior changed.
- [ ] Docs, ADR, `CHANGELOG.md` and translations are updated.
- [ ] No secrets, campaign data or generated files are staged.
- [ ] The change has been reviewed if it touches auth, data, media or the installer.
