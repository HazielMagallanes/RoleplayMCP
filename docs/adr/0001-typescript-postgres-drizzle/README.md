# 0001 — TypeScript workspace, PostgreSQL and Drizzle

- **Status:** Accepted
- **Date:** 2026-12-08

## Context

RoleplayMCP is a local-first personal tool that may later become a deployable
multiplayer campaign server. It needs a typed MCP server, a typed web API, a
React UI and durable relational history. The developer's existing stack is
TypeScript/React/PostgreSQL.

## Decision

- pnpm workspace with five packages: contracts, core, mcp, web, ui.
- Strict TypeScript (6.0, limited by typescript-eslint support) and Node 24+.
- PostgreSQL 18 via Docker Compose, using Drizzle ORM and SQL migrations.
- Hono for the HTTP API and React 19 + Vite + Tailwind 4 for the codex.
- UUIDv7 primary keys, timestamptz, jsonb for tags/modifiers/theme.
- Campaign-scoped tables so multiplayer can later add users/memberships without
  reshaping campaign data.

## Consequences

- One language across server, tools and UI; shared zod contracts.
- Postgres adds a container to local development but matches the intended
  deployment and supports concurrent stdio/web processes safely.
- Drizzle keeps SQL visible and avoids a heavy generated client. Prisma remains a
  viable alternative if the team prefers it.
- Multiplayer auth is explicitly out of scope for v1; localhost is the security
  boundary.
