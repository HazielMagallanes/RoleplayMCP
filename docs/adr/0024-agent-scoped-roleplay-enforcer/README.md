# 0024 — Agent-scoped roleplay enforcer detection

- **Status:** Accepted
- **Date:** 2026-12-13
- **Related:** [0005](../0005-agent-persistence-and-opencode-enforcer/README.md), [0017](../0017-agent-filesystem-and-network-scope/README.md)

## Context

The optional OpenCode enforcer is installed globally and auto-discovered for
every agent. Its turn analysis searched stringified tool **inputs** for
`roleplay_`, `turn_commit`, `campaign_context` and state-tool names. A Build or
Plan session that read or wrote audit reports, source files or documentation
containing those words was therefore misclassified as roleplay, and the sticky
`active` flag then queued reminders and injected the roleplay context addendum
on later Build turns.

OpenCode session messages include an `agent` field (`build`, `plan`,
`roleplay`, ...). The plugin was not using it.

## Decision

- Gate analysis by the latest message's agent: only the configured
  `agentName` (default `roleplay`) is eligible. On a known non-roleplay agent,
  clear the session's active flag and never nudge or inject context.
- Match roleplay activity by exact tool name (`roleplay_<tool>` or
  `mcp__roleplay__<tool>`), not by stringified tool input. `turn_commit` and
  state-changing tools are exact short-name matches.
- Keep Code Mode detection only for a known Roleplay agent and only for
  `execute`/`codemode` inputs that reference `tools.roleplay.<tool>`.
- Require the Roleplay agent in the context hook and track the last agent per
  session, so switching to Build stops the addendum.
- Add an `agentName` option for renamed agents.
- Add synthetic V1/V2 message-shape fixtures and a contract test.

## Consequences

- Build/Plan sessions are never reminded or given the roleplay addendum, even
  when their tools or files contain roleplay strings.
- Roleplay sessions keep the existing reminder behavior, including Code Mode and
  legacy messages without an agent field (exact tool-name fallback).
- Installed plugin copies must be refreshed with the installer after this change.
- If OpenCode changes its session message shape, the fixtures/tests must be
  updated; agent detection and exact-name matching remain the contract.

## Alternatives considered

- Removing the plugin entirely: loses the persistence nudge; agent scoping
  solves the false positives.
- Only matching exact tool names without the agent gate: prevents the reported
  Build false positive from file content, but a Build session using Code Mode
  could still be misclassified; the agent gate is stronger.
- Installing the plugin per agent: OpenCode V2 has no per-agent plugin binding,
  so the plugin is global and must scope itself.
