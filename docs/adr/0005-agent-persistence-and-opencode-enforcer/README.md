# 0005 — Agent-driven persistence and the OpenCode enforcer

- **Status:** Accepted
- **Date:** 2026-12-08

## Context

The MCP server only knows what the agent tells it. There is no server-side hook
into every chat turn. Users want the database current after each turn without
turning the codex into a chat transcript archive. OpenCode exposes session events
and prompts to plugins, but no hard turn-end write boundary.

## Decision

- Make persistence a contract: MCP server instructions + `turn_commit` tool +
  hidden turn events (ADR 0002).
- Ship an optional OpenCode plugin under `integrations/opencode/`. It:
  - activates only for sessions that use roleplay tools;
  - watches `session.execution.succeeded` / `session.idle`;
  - inspects tool parts for state-changing roleplay tools and `turn_commit`;
  - queues a reminder when a dirty turn lacks a commit;
  - caps reminders and never writes campaign data itself.
- Do not build a hard blocker or auto-writer: deriving deltas server-side would
  duplicate the model and risk fabricating state.
- Document that this is a nudge, not a guarantee.

## Consequences

- The server works with any MCP agent; enforcement is an OpenCode-specific
  enhancement.
- A misbehaving/forgetful model can still skip a commit; the UI will show stale
  state until the next commit.
- Plugin APIs are evolving; the integration is tested manually against installed
  OpenCode and kept optional.
