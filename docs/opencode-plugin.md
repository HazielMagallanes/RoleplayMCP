# OpenCode persistence enforcer

The optional plugin lives at
[`integrations/opencode/plugins/roleplay-enforcer`](../integrations/opencode/plugins/roleplay-enforcer).
`pnpm opencode:install --apply --with-plugin` installs it globally after you quit
every OpenCode window, together with the scoped Roleplay agent, using
auto-discovery only. See
[`docs/opencode-agent.md`](opencode-agent.md) and
[`integrations/opencode/README.md`](../integrations/opencode/README.md) for
installation and configuration.

It watches OpenCode session events (`session.execution.succeeded`,
`session.idle`), checks the session's **agent identity**, and queues a single
reminder when state-changing roleplay tools ran without `turn_commit`. It caps
reminders, deduplicates by assistant message, and never writes campaign state
itself.

Detection is deterministic:

- A session is eligible only when its latest message's agent is the configured
  Roleplay agent (`agentName`, default `roleplay`). Build, Plan, General and
  other agents are ignored even if their tool inputs contain roleplay words,
  code snippets, report text or file paths.
- Roleplay tools are matched by exact tool name: `roleplay_<tool>` or
  `mcp__roleplay__<tool>`. Tool inputs are not used for normal detection.
- Code Mode (`execute`/`codemode`) is inspected only for a known Roleplay
  agent, and only for `tools.roleplay.<tool>` calls.
- The context addendum is injected only for an active Roleplay-agent session.
- `agentName` can be set in a manual/project-local plugin entry when the agent is
  renamed. The installer's auto-discovery uses the default `roleplay` name.

The `fixtures/` directory contains small synthetic message shapes for both
OpenCode V1/V2 layouts and build/roleplay/legacy cases; the contract test runs
`analyzeTurn` over each fixture. Update the fixtures when OpenCode changes its
message shape.

Plugin setup never waits for the event stream: it registers the context hook
(bounded by the same timeout), starts event handling in the background, and
returns its cleanup function. Every OpenCode call the plugin makes is bounded
by `requestTimeoutMs` (default 2000 ms), so a stalled request cannot block the
session or startup. Unknown event shapes and missing `system` arrays are
ignored rather than thrown.

It is a nudge, not a guarantee; the MCP server instructions and `turn_commit`
remain the contract.
