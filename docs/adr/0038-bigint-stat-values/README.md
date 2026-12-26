# 0038 — Signed 64-bit stat values with string API boundaries

- **Status:** Accepted
- **Date:** 2026-12-25
- **Related:** [0009](../0009-second-audit-hardening/README.md), [0018](../0018-audit-hardening/README.md)

## Context

ADR 0009 capped stat values, bounds, deltas and per-character maxima at
±1,000,000 to stay within PostgreSQL `integer` and safe JavaScript arithmetic.
That cap is too low for campaigns that track large power levels or long-running
counters. Raising the cap to PostgreSQL `integer` still leaves only
2,147,483,647, while JavaScript numbers lose integer precision above
`Number.MAX_SAFE_INTEGER` (`9,007,199,254,740,991`).

The stats write paths are MCP `stats_define`, `stats_set`, `stats_adjust` and
`turn_commit`; reads flow through character and campaign responses. Keeping the
existing TypeScript/Node API avoids splitting stat rules between the desktop
Rust shell and the shared web/MCP server.

## Decision

- Store `stat_definitions.min_value`, `stat_definitions.max_value`,
  `stat_definitions.default_value`, `character_stats.value` and
  `character_stats.max_value` as PostgreSQL `bigint` with Drizzle
  `bigint(..., { mode: "bigint" })`.
- Validate stat integers against the signed 64-bit range:
  `-9223372036854775808` to `9223372036854775807`.
- Stat inputs accept either a JavaScript safe integer number (preserving
  existing callers) or a decimal integer string. Both normalize to a canonical
  decimal string before storage, hashing or JSONB persistence.
- Stat outputs serialize `value`, `maxValue`, `minValue` and definition bounds
  as canonical decimal strings. This avoids precision loss in JSON/JavaScript
  consumers and keeps `turn_commit` change payloads JSON-serializable.
- Core stat rules and the UI progress bar perform arithmetic with `bigint`.
  The UI also exposes exact values through `aria-valuetext` because ARIA
  numeric attributes are JS numbers.
- Inputs outside the signed 64-bit range, fractional values and malformed
  strings are rejected at the contract boundary.

## Consequences

- Existing `integer` stat data widens losslessly in migration `0014`.
- Values above one million and up to `9223372036854775807` are supported;
  values outside signed 64-bit still require a `numeric` or string-bigint
  redesign.
- API and MCP consumers now receive stat values and bounds as decimal strings;
  callers that send safe integers continue to work.
- The stat-limit portion of ADR 0009 is superseded by this decision.
- No Rust endpoint split or duplicate stat validation is introduced.
