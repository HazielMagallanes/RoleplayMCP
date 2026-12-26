# 0040 — Link existing OpenCode sessions to campaign chat

- **Status:** Accepted
- **Date:** 2026-12-26
- **Related:** [0039](../0039-desktop-campaign-chat/README.md)

## Context

ADR 0039 made campaign chat create a dedicated OpenCode session lazily the first
time an unmapped campaign opened Chat. Campaigns already in progress already
have OpenCode sessions from the CLI/TUI, often with substantial history. Forcing
a fresh empty session would split an ongoing campaign and disrupt users who
upgraded after playing.

Campaigns also need to stay one-to-one with an OpenCode session: two campaigns
must not silently share the same transcript, and linking must never rewrite an
existing OpenCode session.

## Decision

- An unmapped campaign opens an onboarding chooser instead of auto-creating a
  session. The user can either track an existing root OpenCode session or
  explicitly start a new dedicated chat.
- `GET /api/campaigns/:campaign/chat` returns an unlinked snapshot with
  `session: null` and an empty message/ask list without starting OpenCode.
- `GET /api/campaigns/:campaign/chat/sessions` lists recent non-archived root
  OpenCode sessions through the local OpenCode API. Results support a search
  query and cursor pagination and show title, id, agent, model, directory,
  update time, running state and any campaign already linked to that session.
- `POST /api/campaigns/:campaign/chat/session` accepts either
  `{ mode: "existing", sessionId }` or `{ mode: "new" }`:
  - Tracking an existing session verifies it exists, rejects child/subagent
    sessions, rejects sessions linked to another campaign, and saves only the
    `campaign_chat_sessions` mapping. It does not post synthetic campaign-scope
    messages, rename metadata, archive or otherwise modify the OpenCode session.
  - Starting a new dedicated session keeps ADR 0039's create + campaign-scope
    binding flow.
  - Concurrent link operations are serialized in the service.
- The mapping's `opencode_session_id` index becomes unique in migration `0016`.
  Linking a session already assigned to another campaign returns
  `409 CONFLICT`.
- A linked campaign exposes a **Change session** flow to re-link or start a new
  dedicated session. Switching is blocked while the current session is actively
  running, requires confirmation, and leaves the previous OpenCode session
  untouched. Existing mapped-session `404` recovery remains as defined by ADR 0039.
- Other chat actions and SSE require a linked session; unlinked campaigns
  receive a `409 CONFLICT` instead of creating a session implicitly. The UI
  only opens SSE after a session is linked.

## Consequences

- Existing campaigns can continue using their current OpenCode history in the
  desktop Chat page without creating duplicate sessions or modifying the
  original session.
- Browser hosting stays read-only: desktop-only routes are not registered in
  web mode.
- `campaign_chat_sessions` enforces one session per campaign and one campaign
  per OpenCode session. Recovering a deleted mapped session still creates a new
  dedicated session because the previous session no longer exists.
- The chooser lists root, non-archived sessions from the user's local OpenCode
  data; sessions linked elsewhere remain visible but disabled with the campaign
  label.
