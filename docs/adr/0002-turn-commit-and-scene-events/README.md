# 0002 — Turn commits and curated scene events

- **Status:** Accepted
- **Date:** 2026-12-08

## Context

The roleplay agent narrates in turns. Campaign state (HP, inventory,
relationships, faction standing, world state, time) can change every turn, but
the MCP server cannot observe conversation turns by itself. Writing one visible
timeline row per message would flood the codex; writing only at session end
leaves the UI stale and risks losing state.

## Decision

- `turn_commit` is the normal play-time save point. It atomically records a
  hidden `kind = 'turn'` event and applies typed state deltas in one Postgres
  transaction.
- Curated `event_record` writes scenes, milestones and session summaries.
- The timeline hides turns by default; a toggle reveals the full turn log.
- Server instructions require a commit before ending a turn where state changed,
  and prohibit duplicating a delta through domain tools and `turn_commit`.
- `campaign.last_played_at` and the latest turn summary support recaps.
- An optional OpenCode plugin watches session events and queues a reminder when
  state-changing tools run without a commit. It never writes state itself.

## Consequences

- The UI can be current after every meaningful turn while the main timeline stays
  readable.
- Atomicity prevents partial saves; invalid changes roll back the event too.
- Persistence remains agent-driven. The plugin is a nudge, not a guarantee; the
  limitation is documented rather than hidden.
- Turn events can be audited through their `changes` JSON.
