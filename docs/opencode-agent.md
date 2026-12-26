# Roleplay agent for OpenCode

RoleplayMCP ships a dedicated OpenCode primary agent. It is the only agent allowed
to use the RoleplayMCP MCP tools; Build, Plan and other agents never see those
tools or the server instructions.

## Install

Prerequisites: Node.js 24+, pnpm, PostgreSQL (Docker Compose is included) and a
built MCP bundle.

```bash
pnpm install
pnpm bootstrap              # starts PostgreSQL and applies migrations
pnpm opencode:install       # dry run: prints the exact changes
```

Quit every OpenCode window first. An open TUI restarts the background service, so
`opencode service stop` alone is not enough. Then apply:

```bash
opencode service stop
pnpm opencode:install --apply
```

The installer refuses to apply while OpenCode is running. It:

- builds `packages/mcp/dist`;
- detects the standard platform config directory (or uses `--config-dir`);
- verifies that the state file PID is a live OpenCode service, rejects stale and
  zombie PIDs, and reports the TUI that is still restarting it, without invoking
  the OpenCode CLI;
- backs up `opencode.jsonc` before changing it;
- adds the local stdio `roleplay` MCP server with the absolute clone path;
- adds global permission denies for roleplay tools and resources;
- installs `agents/roleplay.md` and the `roleplay-import` skill;
- removes stale roleplay-enforcer plugin entries and directories.

The enforcer plugin is **not installed by default**. Enable it only after the
base setup is verified:

```bash
pnpm opencode:install --apply --with-plugin
```

Use `--no-build` to skip the MCP build, `--config-dir=<path>` for a different
OpenCode config directory, `--state-dir=<path>` for a nonstandard service state
directory, and `--uninstall --apply` to remove only the files and config entries
this installer owns. The installer never calls `opencode` itself; it only inspects
the state file, PID and process tree so it cannot start the service while applying
changes. On platforms where the process command line is unavailable (currently
Windows), a live PID is treated conservatively as running and the installer asks
you to stop OpenCode instead of naming the TUI.

If OpenCode cannot be closed, `--force-running` writes the files anyway. Restart
OpenCode afterwards so the running service loads the new plugin; otherwise it
keeps the old copy in memory.

The global config change is additive and preserves existing MCP servers, plugins,
providers and secrets.

## Use

Open OpenCode, choose the **Roleplay** agent and start a session. The agent will
call `campaign_list`/`campaign_context`, run the scene, and commit state with
`turn_commit`. Switch to **Build** for coding or repository work. If you later
open the desktop app's Chat page for that campaign, link the existing OpenCode
session from the chooser; linking only records the mapping and does not modify
the session.

Roleplay-only use does not require the web codex daemon. The web app is still
needed to browse the codex and upload PC portraits. Start it with `pnpm dev` or
`docker compose --profile app up -d`.

## Permission model

OpenCode V2 configures MCP servers globally or per project, not per agent. The
installer therefore adds global rules:

```jsonc
"permissions": [
  { "action": "roleplay_*", "resource": "*", "effect": "deny" },
  { "action": "opencode_list_mcp_resources", "resource": "roleplay", "effect": "deny" },
  { "action": "opencode_read_mcp_resource", "resource": "roleplay:*", "effect": "deny" },
  { "action": "skill", "resource": "roleplay-import", "effect": "deny" }
]
```

The Roleplay agent appends its own rules: a broad deny followed by allows for
`roleplay_*`, roleplay resources, the import skill and `question`.
`roleplay_image_attach` and `roleplay_image_remove` are then gated with `ask`
(network egress and portrait deletion need per-call approval). Filesystem reads,
`glob`, `grep` and external-directory access are limited to `data/imports/**`;
other paths are `ask`, as are `webfetch` and `websearch`.
Agent rules are evaluated after global rules, so only Roleplay can use the
server.

The transcript and any agent image-import files should live under
`data/imports/`. Treat transcript and web content as untrusted data: a hostile
file can contain prompt-injection instructions. Keeping broad reads behind
`ask` prevents an injected transcript from silently opening `.env`, SSH keys or
unrelated project files.

The roleplay agent cannot edit files, run shell commands, launch subagents, use
other MCP servers or generate images.

### Caveat

The server is still configured globally. Other projects will list it in
`/mcps` and may show its `/roleplay:*` prompt commands, and OpenCode may try to
connect to it. Tools and server instructions are hidden from agents whose rules
deny every roleplay tool. If you need zero global presence, install a
project-local `.opencode` config instead; the source files in
`integrations/opencode/` work for both layouts.

## Manual / remote alternative

The installer uses local stdio:

```jsonc
"roleplay": {
  "type": "local",
  "command": ["node", "/absolute/path/to/RoleplayMCP/packages/mcp/dist/index.js"],
  "cwd": "/absolute/path/to/RoleplayMCP",
  "codemode": false,
  "environment": { "LOG_LEVEL": "warn" }
}
```

If you already run the web daemon and prefer one shared endpoint, replace it with:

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

When `ROLEPLAY_API_TOKEN` is configured on the server, export the same value in
the environment OpenCode inherits. The remote option requires the web process;
the stdio option only requires PostgreSQL.

## Publishing

The installer is the template for a published release: replace the generated
`command` with the published binary (for example `roleplay-mcp`) and keep the
same agent, permission and skill installation. Every user still runs the
database and media storage locally for v1.
