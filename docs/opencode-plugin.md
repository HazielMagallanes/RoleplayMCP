# OpenCode persistence enforcer

The optional plugin lives at
[`integrations/opencode/plugins/roleplay-enforcer`](../integrations/opencode/plugins/roleplay-enforcer).
`pnpm opencode:install --apply --with-plugin` installs it globally together with
the scoped Roleplay agent, using auto-discovery only. See
[`docs/opencode-agent.md`](opencode-agent.md) and
[`integrations/opencode/README.md`](../integrations/opencode/README.md) for
installation and configuration.

It watches OpenCode session events (`session.execution.succeeded`,
`session.idle`), inspects tool parts for roleplay activity, and queues a single
reminder when state-changing tools ran without `turn_commit`. It caps reminders,
deduplicates by assistant message, and never writes campaign state itself.

Plugin setup never waits for the event stream: it registers the context hook
(bounded by the same timeout), starts event handling in the background, and
returns its cleanup function. Every OpenCode call the plugin makes is bounded
by `requestTimeoutMs` (default 2000 ms), so a stalled request cannot block the
session or startup. Unknown event shapes and missing `system` arrays are
ignored rather than thrown.

It is a nudge, not a guarantee; the MCP server instructions and `turn_commit`
remain the contract.
