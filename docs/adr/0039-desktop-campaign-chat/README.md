# 0039 — Desktop campaign chat backed by local OpenCode

- **Status:** Accepted
- **Date:** 2026-12-26
- **Related:** [0037](../0037-tauri-desktop-app/README.md), [0010](../0010-scoped-opencode-roleplay-agent/README.md)

## Context

The desktop codex already runs the shared React UI inside Tauri with a
loopback Node sidecar, while OpenCode is the primary agent setup for
RoleplayMCP. Users want to talk to the Roleplay agent directly inside a campaign
without switching windows or reconfiguring provider credentials. Browser/web
hosting must stay read-only by default: it has no local OpenCode process to own
and must not expose an unauthenticated agent proxy on shared deployments.

Each campaign needs stable continuity. A chat must never drift into another
campaign, must survive app restarts, and must recover only when OpenCode deletes
or can no longer find the underlying session. The implementation must also
avoid storing provider keys or bypassing OpenCode's own tool-permission
approvals.

## Decision

- Add a native **Campaign Chat** page at `/c/:campaign/chat` and show its
  sidebar link only when the desktop runtime config is present. Browser hosting
  renders an explanatory read-only state and registers no chat API routes.
- Persist a one-to-one campaign ↔ OpenCode session mapping in PostgreSQL table
  `campaign_chat_sessions` (migration `0015`): `campaign_id` primary key with
  `ON DELETE CASCADE`, plus `opencode_session_id` with a lookup index. The
  table is created and owned by `@roleplay/core`.
- In desktop mode the Node sidecar owns a lazy `OpenCodeServer` process manager.
  It locates the installed CLI via `ROLEPLAY_OPENCODE_BIN`, `PATH`, or common
  install locations, reserves an ephemeral loopback port, generates a random
  per-launch password passed through `OPENCODE_PASSWORD` /
  `OPENCODE_SERVER_PASSWORD`, strips `ROLEPLAY_API_TOKEN` from the child
  environment, polls `/api/info` with a timeout, and stops the child when the
  sidecar shuts down. The OpenCode URL and password never reach the webview.
- `CampaignChatService` speaks the OpenCode V2 HTTP API through Basic auth.
  On first use for a campaign it creates a session with the `roleplay` agent,
  the campaign title/metadata and a workspace directory whose `data/imports/**`
  resolves to RoleplayMCP's imports, then posts a `resume: false` synthetic
  campaign-scope message before saving the mapping. Concurrent creations for
  one campaign are coalesced; an existing mapping is reused unless OpenCode
  returns 404, in which case a replacement session is created and saved.
- Expose narrow campaign-scoped routes through the existing authenticated API
  surface: state snapshot, send prompt, interrupt, permission reply, form reply
  and cancel, plus an SSE stream. Prompting while execution is active returns
  `409 CONFLICT`. OpenCode authentication errors and unavailable processes are
  translated to a sanitized `503 SERVICE_UNAVAILABLE`. Routes inherit the
  existing host/origin, token/session, rate-limit, body-limit and CSP
  middleware.
- Stream only the mapped campaign session's events over SSE: execution status,
  assistant text deltas, tool input/result activity, permission requests and
  OpenCode question forms. SSE is treated as live-only/volatile: the UI loads a
  snapshot on mount, reconnects with a delay, and reloads the snapshot when
  execution ends or the stream drops.
- Build the chat UI with semantic headings/forms/log regions and full keyboard
  access, Markdown rendering with raw HTML/images disabled, streaming assistant
  text, tool statuses, permission approve-once/always/reject actions, dynamic
  OpenCode question forms, an accessible composer and a Stop control. English
  and Spanish UI keys are kept in parity.

## Consequences

- Chat requires a locally installed and signed-in OpenCode CLI; chat uses the
  user's existing OpenCode configuration, agents and provider authentication.
  RoleplayMCP stores no provider credentials.
- OpenCode sessions and transcripts live in OpenCode's own storage; PostgreSQL
  stores only the campaign mapping. Deleting a campaign cascades the mapping,
  while deleting an OpenCode session is recovered automatically on next use.
- Desktop sidecar shutdown stops the chat OpenCode server. Closing the desktop
  app still leaves the local PostgreSQL daemon available for OpenCode CLI use.
- Browser/web hosting remains read-only for chat and returns 404 for chat
  routes; `docs/openapi.json` intentionally does not publish these
  desktop-only routes.
- Tests cover contracts, migration/mapping persistence, HTTP client, process
  manager lifecycle against fake executables, service session reuse/recovery,
  route validation/security/SSE behavior, stream parsing, reducer, forms and
  the React page. Verification relies on a mock OpenCode HTTP/SSE server; no
  model calls or real credentials are needed in CI.
