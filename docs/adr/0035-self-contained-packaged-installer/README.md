# 0035 — Self-contained packaged installer

- **Status:** Accepted; partially superseded by [0037](../0037-tauri-desktop-app/README.md)
- **Date:** 2026-12-24
- **Related:** [0019](../0019-audit-hardening-responsive-reads/README.md), [0034](../0034-complete-mcp-tool-annotations/README.md)

## Context

Non-technical users need a one-command install on Linux, Windows and macOS.
Docker is not acceptable for end users because Docker Desktop/WSL/Hyper-V
conflicts with tools such as Riot Vanguard and requires admin privileges and
system services. End users also cannot be expected to install Node.js, pnpm,
Git or manage a database service. The previous OpenCode installer assumed a
developer checkout with Node/pnpm and PostgreSQL from Docker Compose.

The current release is a web-only codex that opens in the system browser. An
embedded-browser desktop app is planned for the next release, and automatic
setup for agents beyond OpenCode is future work.

## Decision

- Bundle the official Node.js runtime and native PostgreSQL binaries from the
  `@embedded-postgres/*` optional packages into per-platform release archives
  (`linux-x64`, `linux-arm64`, `darwin-x64`, `darwin-arm64`, `windows-x64`).
  Build each archive natively in GitHub Actions, publish stable asset names plus
  `.sha256` checksums, and upload `install.sh` / `install.ps1` as release assets
  so `releases/latest/download/...` one-liners work.
- Implement the per-user embedded database lifecycle in
  `packages/core/src/local-db.ts`:
  - initialize a cluster with `initdb` on a random free loopback port with a
    random password stored in a mode-`0600` `runtime.json`;
  - start/stop/probe with bundled `pg_ctl` and run migrations through
    `preparePackagedRuntime` on every packaged start/setup; serialize startup
    with a lock file and recover from stale locks/port conflicts;
  - keep all state under per-user data directories (overridable through
    `ROLEPLAY_DATA_DIR`), never a system service or root-owned location.
- Provide a packaged CLI (`scripts/opencode/cli.ts`) with `setup`, `start`,
  `stop`, `status` and `uninstall`. `start` launches the web server on loopback
  and opens the system browser (`ROLEPLAY_OPEN_BROWSER=1`); `setup` applies
  migrations and configures OpenCode using absolute bundled Node/MCP paths and
  `ROLEPLAY_PACKAGED=1` environment entries. Extend
  `scripts/opencode/installer.ts` with explicit `nodePath`, `mcpEntry` and
  `runtimeEnv` options while preserving backups/atomic writes and never
  invoking the `opencode` CLI.
- Ship `scripts/install.sh` and `scripts/install.ps1` that verify checksums,
  install per user under `~/.local/share/roleplaymcp`, `~/Library/Application
Support/RoleplayMCP` or `%LOCALAPPDATA%\RoleplayMCP`, create launchers/app
  shortcuts, update without deleting `data/`, and support uninstall with
  optional explicit purge. Document everything in `docs/install.md` and the
  README Download section (with Spanish translation).
- Leave explicit TODOs for: additional MCP agents (Claude Code, Codex CLI,
  Cursor, Windsurf), the embedded-browser desktop app, and Windows/macOS code
  signing/notarization. Unsigned packages may trigger OS warnings until signing
  is configured.

## Consequences

- End users get a self-contained local app with no Docker/Vanguard conflict, no
  admin rights, no system services and no pre-installed toolchain, while data
  remains in a user-owned directory that survives updates and uninstall.
- Release archives are large (bundled Node.js + PostgreSQL platform binaries)
  and must be built natively per platform, which the release workflow does.
- PostgreSQL runs as a per-user background process until `roleplaymcp stop` or
  uninstall because OpenCode's MCP stdio process shares the same local database;
  closing the browser does not stop the database.
- Existing Docker Compose development/test workflow remains unchanged; release
  packaging and installers must be kept in sync with new migrations/assets.
- Auto-configuration currently supports OpenCode only, and releases remain
  unsigned until code-signing credentials are configured; both are tracked
  TODOs.
