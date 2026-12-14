# OpenCode integration

## Quick install

```bash
pnpm install
pnpm bootstrap              # PostgreSQL + migrations
pnpm opencode:install       # dry run, prints the exact changes
```

Quit every OpenCode window first. An open TUI restarts the background service, so
stopping the service alone is not enough. Then apply:

```bash
opencode service stop
pnpm opencode:install --apply
```

The installer adds a global `roleplay` MCP server, a **Roleplay** primary agent,
global permission denies for every other agent, and the import skill. It preserves
existing OpenCode settings, backs up the config before changing it, keeps the
config file mode (default `0600`), follows config symlinks instead of replacing
them, and restores removed paths if a later copy fails. It verifies that the
service PID belongs to an OpenCode service, names a TUI that is still restarting
it, and ignores stale or zombie state. It never invokes the `opencode` CLI, so it
cannot start the service or trigger a reload while writing.

The enforcer plugin is not installed by default. Enable it after the base setup
works:

```bash
pnpm opencode:install --apply --with-plugin
```

Useful flags:

```bash
pnpm opencode:install --no-build
pnpm opencode:install --config-dir=/path/to/opencode-config
pnpm opencode:install --uninstall --apply
pnpm opencode:install --apply --force-running   # only when you cannot quit OpenCode
```

See [`docs/opencode-agent.md`](../../docs/opencode-agent.md) for the full design.

## MCP transport

The installer uses local stdio by default:

```jsonc
"roleplay": {
  "type": "local",
  "command": ["node", "/absolute/path/to/RoleplayMCP/packages/mcp/dist/index.js"],
  "cwd": "/absolute/path/to/RoleplayMCP",
  "codemode": false,
  "environment": { "LOG_LEVEL": "warn" }
}
```

`cwd` is the clone root, so the server loads the repo `.env` and default
`data/media` / `data/imports` paths. No web daemon is needed for roleplay-only
use.

If you run the web daemon and prefer one shared endpoint, use remote HTTP:

```jsonc
"roleplay": {
  "type": "remote",
  "url": "http://127.0.0.1:4317/mcp",
  "oauth": false,
  "codemode": false,
  "headers": {
    "Authorization": "Bearer {env:ROLEPLAY_API_TOKEN}"
  }
}
```

Export `ROLEPLAY_API_TOKEN` when the server is token-protected.

## Agent and permissions

The roleplay agent lives at `agents/roleplay.md`. It can use only roleplay MCP
tools, the import skill and questions, with filesystem reads limited to
`data/imports/**`; other reads, external directories, `webfetch`, `websearch`,
`roleplay_image_attach` and `roleplay_image_remove` require approval. Edits,
shell, subagents, image generation and other MCP servers are denied.

Because OpenCode V2 has no per-agent MCP binding, the installer also adds global
denies:

```jsonc
"permissions": [
  { "action": "roleplay_*", "resource": "*", "effect": "deny" },
  { "action": "opencode_list_mcp_resources", "resource": "roleplay", "effect": "deny" },
  { "action": "opencode_read_mcp_resource", "resource": "roleplay:*", "effect": "deny" },
  { "action": "skill", "resource": "roleplay-import", "effect": "deny" }
]
```

The roleplay agent appends its own allow rules, so only it gets the tools. Other
agents also lose the server instructions. Other projects may still list the
server and its `/roleplay:*` prompt commands; tools and instructions remain
hidden.

## Import skill

The installer copies `skills/roleplay-import/SKILL.md` into the global OpenCode
skills directory. The MCP prompt `/roleplay:import_from_transcript` covers the
same flow for any MCP client.

## Persistence enforcer plugin

With `--with-plugin`, the installer copies `plugins/roleplay-enforcer` into the
global OpenCode plugin directory and relies on auto-discovery only; it never also
adds a `plugins` entry. It does not write campaign state; it queues a reminder
when a roleplay turn changed state without `turn_commit`.

Modes:

- `remind` (default) — only when state-changing roleplay tools ran without a
  `turn_commit`.
- `strict` — every roleplay turn without a `turn_commit`.
- `off` — disable the plugin.

Limitations:

- OpenCode plugin APIs evolve; test against the version you run.
- Detection is agent-scoped: it only considers the configured Roleplay agent
  (`agentName`, default `roleplay`) and exact roleplay tool names. Build/Plan
  sessions are ignored even when their files or tool inputs mention roleplay
  strings. Code Mode is inspected only for a known Roleplay agent.
- It is a nudge, not a guarantee. It caps reminders per session.
- A session only becomes roleplay after a roleplay tool is used, so ordinary
  coding sessions are not interrupted.
- Synthetic V1/V2 message-shape fixtures cover this contract; refresh them if
  OpenCode changes its session message layout.
- Setup returns without waiting for the event stream, and every OpenCode call is
  bounded by a timeout, so a slow or stalled request cannot hang the session.
  `requestTimeoutMs` defaults to 2000 ms.
