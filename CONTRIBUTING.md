# Contributing to RoleplayMCP

Thanks for helping. RoleplayMCP is local-first campaign memory for AI roleplay;
please keep changes focused, tested and documented.

By participating, you agree to the [Code of Conduct](CODE_OF_CONDUCT.md). Report
security issues privately per [SECURITY.md](SECURITY.md), never in a public
issue.

## Prerequisites

- Node.js 24+
- pnpm 11 (the repo pins `packageManager`)
- Docker + Docker Compose (PostgreSQL and Testcontainers)
- Optional: OpenCode for the agent and enforcer plugin

## Setup

```bash
pnpm install
pnpm bootstrap
pnpm seed:demo   # optional
```

## Development workflow

1. Open an issue for non-trivial changes so the approach can be discussed.
2. Create a focused branch.
3. Write a failing test first (TDD).
4. Implement the smallest change that makes it pass.
5. Update docs, ADRs, `CHANGELOG.md` and translations when affected.
6. Run the checks below.
7. Open a pull request using the template.

## Checks

```bash
pnpm format:check
pnpm lint
pnpm typecheck
pnpm test
pnpm test:coverage
pnpm build
# or all at once
pnpm check
```

For UI or API behavior changes, also run:

```bash
pnpm test:e2e
```

Targeted suites:

```bash
pnpm --filter @roleplay/core test
pnpm --filter @roleplay/mcp test
pnpm --filter @roleplay/web test
pnpm --filter @roleplay/ui test
pnpm test:installer
pnpm --filter roleplay-enforcer test
pnpm test:suites                    # all root risk and contract suites
pnpm test:suites tests/security     # one root suite folder
```

Core, MCP, web and root suite tests use Testcontainers; Docker must be running.
The root suites share one PostgreSQL container and isolate data per worker; see
[`docs/testing.md`](docs/testing.md) for suite ownership and harness rules. The
e2e suite is self-contained: it builds the app, starts an isolated PostgreSQL
container, seeds its own fixture campaign, runs the built web server and tears
everything down. Docker and Playwright Chromium are required; no local API or
demo database is reused.

## Architecture and conventions

- `packages/contracts` — Zod schemas and shared types. Add or change schemas
  here first.
- `packages/core` — database, services, resolvers and media. Business logic
  lives in services, not route handlers or MCP tools.
- `packages/mcp` — MCP tools, prompts and server instructions.
- `packages/web` — Hono API, OpenAPI, media routes, HTTP MCP and static UI.
- `packages/ui` — React 19 + Vite + Tailwind codex.
- `integrations/opencode` — global Roleplay agent, import skill and optional
  enforcer plugin.

Rules:

- TypeScript strict; do not introduce `any`.
- Validate input at boundaries with Zod.
- Use Drizzle migrations (`pnpm db:generate`); do not hand-edit generated
  snapshots.
- Keep transactions short; no remote calls inside a transaction.
- React function components and hooks only; follow accessibility and
  `react-hooks` rules.
- Update `docs/api.md` and the OpenAPI document when the HTTP API changes.
- Record significant decisions as a new ADR in `docs/adr/` (append-only).
- Never commit `.env`, `data/`, campaign content, secrets, `dist/` or
  `node_modules/`.

## Commits and pull requests

- Use Conventional Commits: `feat`, `fix`, `docs`, `refactor`, `test`, `chore`,
  `perf`, `build`, `ci`, `style`.
- Keep one logical change per commit; add a short body for non-trivial changes.
- Reference the issue in the pull request description.
- Include tests, docs/ADR updates, changelog and translation notes.
- For UI changes, include screenshots or a short recording.
- Do not commit or push on behalf of someone else without their approval.

## Changelog

Add user-visible changes under `[Unreleased]` in [CHANGELOG.md](CHANGELOG.md).
Maintainers move entries into a version on release.

## Translations

English is canonical. Put documentation translations under
[`translations/<language-code>/`](translations/README.md), never as root-level
`README.<code>.md`. Keep code, commands, environment variables and API names
unchanged. React UI locales remain in `packages/ui/src/i18n/` and must keep key
parity with `en.json`.

## Security

- Do not open public issues for vulnerabilities; follow
  [SECURITY.md](SECURITY.md).
- Changes touching authentication, authorization, personal data, media fetching
  or the OpenCode installer require an explicit security review.
- Do not log campaign prose, tokens or personal data.
- Treat all input as untrusted; use parameterized queries and validate at
  boundaries.

## AI coding agents

Read [AGENTS.md](AGENTS.md) before changing code. It contains repo-specific
commands and safety rules, including the OpenCode installer restrictions.

## License

By contributing, you agree that your contributions are licensed under the
[MIT License](LICENSE).
