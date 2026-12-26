# Install RoleplayMCP

RoleplayMCP ships as a self-contained, per-user desktop app bundle. You do not
need Docker, Docker Compose, WSL, Node.js, pnpm, Git, administrator/root
permissions, kernel drivers or system services. The release archive contains the
Tauri desktop app, its own Node.js runtime, native PostgreSQL binaries,
migrations, shared UI assets and MCP server.

The desktop app opens the codex in its own native window. Explicit browser
hosting for advanced deployments is still available through `roleplaymcp web`
or Docker Compose; see [web-hosting.md](web-hosting.md).

## Requirements

- **Linux** x64 or arm64 with the WebKitGTK 4.1 runtime installed by the desktop
  distribution (`webkit2gtk-4.1` on Arch, `libwebkit2gtk-4.1-0` on Debian/Ubuntu,
  `webkit2gtk4.1` on Fedora)
- **macOS** x64 or Apple silicon (arm64); WKWebView is built into macOS
- **Windows** x64 (64-bit); WebView2 runtime is included in modern Windows 10/11
- Linux/macOS: `curl`, `tar` and `sha256sum` or `shasum`
- Windows: Windows PowerShell 5.1 or newer

> **Unsigned builds:** Windows SmartScreen or macOS may show a warning until
> code-signing certificates and notarization are configured. Verify the release
> checksums and continue only if you trust the release source.

## One-command install

### Linux and macOS

```bash
curl -fsSL https://github.com/HazielMagallanes/RoleplayMCP/releases/latest/download/install.sh | sh
```

### Windows (PowerShell)

```powershell
irm https://github.com/HazielMagallanes/RoleplayMCP/releases/latest/download/install.ps1 | iex
```

The installer:

1. Detects your operating system and CPU architecture and downloads the matching
   `roleplaymcp-<target>.tar.gz` or `.zip` plus its `.sha256` checksum from the
   latest GitHub Release.
2. Verifies the archive SHA-256 and stops any existing RoleplayMCP local
   database before replacing the application files.
3. Installs under your user profile, preserving campaign data across updates.
4. Creates a launcher and native app shortcuts — Linux application-menu and
   Desktop entries, macOS `~/Applications/RoleplayMCP.app` and a Desktop app
   link, or Windows Start Menu and Desktop shortcuts — that open the Tauri
   desktop window.
5. Initializes the bundled PostgreSQL cluster on `127.0.0.1` with a random
   password, applies migrations and configures OpenCode automatically with
   absolute paths to the bundled Node.js and MCP server.

Quit all OpenCode windows before running the installer. The installer checks the
OpenCode background service and refuses to edit its config while OpenCode is
active; interactive installs that fail this check can be retried after quitting
OpenCode, or with `--force-running` when you are sure it is safe.

### Optional setup flags

On Linux and macOS, pass flags after `sh -s --`:

```bash
curl -fsSL https://github.com/HazielMagallanes/RoleplayMCP/releases/latest/download/install.sh | sh -s -- --with-plugin
```

- `--with-plugin` installs the optional OpenCode persistence enforcer plugin.
- `--config-dir=<path>` and `--state-dir=<path>` override OpenCode detection.
- `--force-running` bypasses the OpenCode running-process guard.
- `--data-dir=<path>` overrides the data directory; `ROLEPLAY_DATA_DIR` is also
  honored by the bundled commands.

You can also set `ROLEPLAY_INSTALL_DIR` to choose the install root,
`OPENCODE_CONFIG_DIR` / `OPENCODE_STATE_DIR` for non-standard OpenCode paths,
`ROLEPLAY_VERSION=v0.4.0` to download a specific release, or
`ROLEPLAY_BUNDLE_BASE_URL` to point at a mirror or local `file://` directory.

## Default locations

| Platform    | Install root                                   | Launcher / shortcut                                                                                                                                        |
| ----------- | ---------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Linux       | `${XDG_DATA_HOME:-~/.local/share}/roleplaymcp` | `~/.local/bin/roleplaymcp`, Tauri app at `app/desktop/RoleplayMCP`, app-menu `roleplaymcp.desktop` and a Desktop copy when an XDG desktop directory exists |
| macOS       | `~/Library/Application Support/RoleplayMCP`    | launcher in `.../bin/roleplaymcp`, `~/Applications/RoleplayMCP.app` and `~/Desktop/RoleplayMCP.app` symlinks to the bundled Tauri app                      |
| Windows x64 | `%LOCALAPPDATA%\RoleplayMCP`                   | `%LOCALAPPDATA%\RoleplayMCP\bin\roleplaymcp.cmd`, Start Menu `RoleplayMCP` and Desktop `RoleplayMCP.lnk` shortcuts to `app\desktop\RoleplayMCP.exe`        |

Inside the install root:

- `app/` — bundled application, Node.js runtime, PostgreSQL binaries, Tauri desktop app (`app/desktop/`) and dependencies.
- `data/` — campaign data, local PostgreSQL cluster, `runtime.json`, media and imports.
- `bin/` — per-user launcher.

The data directory contains PostgreSQL's `postgres/` cluster, `postgres.log`,
`desktop.log`, `runtime.json` (mode `0600`, generated port and credentials),
`media/` and `imports/`. Never commit or share the data directory or
`runtime.json`.

## Start, stop and daily use

Launch **RoleplayMCP** from its Desktop icon, the Linux app menu, Windows
Start Menu, macOS Launchpad/`~/Applications`, or run the launcher:

```bash
roleplaymcp start
```

`start` opens the Tauri desktop window. The desktop frontend is embedded in the
app and renders immediately while its bundled Node API sidecar starts on an
ephemeral loopback port, starts PostgreSQL if needed and applies migrations.
Closing the desktop window stops the Node API sidecar while the local database
can stay running for OpenCode.

```bash
roleplaymcp status          # inspect local database state and port
roleplaymcp stop            # stop the local PostgreSQL database
roleplaymcp setup           # re-apply OpenCode configuration and migrations
roleplaymcp web             # explicit browser/web hosting mode (advanced)
roleplaymcp web --open      # web mode and open the system browser
roleplaymcp web --port=4317 # explicit web port
```

Desktop logs are written to `<data-dir>/desktop.log` (and PostgreSQL to
`<data-dir>/postgres.log`). The desktop window launches the bundled Node backend
automatically; you should not need a terminal window.

On Linux/macOS the launcher is directly at `<install-root>/bin/roleplaymcp`
(and usually symlinked at `~/.local/bin/roleplaymcp`). On Windows run
`%LOCALAPPDATA%\RoleplayMCP\bin\roleplaymcp.cmd`. Add the appropriate directory
to `PATH` if you want the bare `roleplaymcp` command in a new shell.

The codex desktop API and MCP server bind to loopback only. RoleplayMCP is
single-user and pre-1.0; do not expose it publicly without the explicit web
hosting hardening in [web-hosting.md](web-hosting.md). See
[operations.md](operations.md) and [SECURITY.md](../SECURITY.md).

## OpenCode integration

The desktop app's **Chat** page lets you talk to the Roleplay agent inside each
campaign using your locally installed OpenCode: install/sign in to OpenCode as
usual, and RoleplayMCP starts a private loopback `opencode serve` process as
needed without storing provider keys. For campaigns already running in OpenCode,
Chat opens a chooser to link the existing session to track; linking does not
modify that session, and switching later leaves the previous session untouched.
New dedicated chats get one persistent OpenCode session per campaign with
streaming replies, tool activity, permission approvals and OpenCode question
forms. Set `ROLEPLAY_OPENCODE_BIN` if `opencode` is not on `PATH`. Browser
hosting keeps chat disabled. See ADRs 0039 and 0040.

`setup` detects the standard OpenCode config directory for your OS (or uses
`OPENCODE_CONFIG_DIR` / `--config-dir`) and:

- adds a `roleplay` local MCP server whose command uses the bundled Node.js and
  MCP entry point with absolute paths and `ROLEPLAY_PACKAGED=1`,
  `ROLEPLAY_DATA_DIR`, `ROLEPLAY_MIGRATIONS_DIR`;
- installs the **Roleplay** agent, import skill and, with `--with-plugin`, the
  optional persistence enforcer plugin;
- scopes roleplay tools to the Roleplay agent;
- backs up existing config and agent files as `*.bak-<timestamp>` and writes
  config atomically.

The installer never invokes the `opencode` CLI. Quit all OpenCode windows before
setup, then reopen OpenCode, select the **Roleplay** agent and run
`/roleplay:new_campaign`.

Automatic setup currently supports OpenCode only. Additional AI agents
(Claude Code, Codex CLI, Cursor, Windsurf) are an explicit TODO/roadmap item;
see [opencode-agent.md](opencode-agent.md) and
[integrations/opencode](../integrations/opencode/) for manual MCP wiring today.

## Update

Quit the RoleplayMCP desktop app and OpenCode before updating. Re-run the same
one-command installer. It verifies the new archive, stops the database, replaces
`app/` while keeping `data/`, applies new migrations, updates OpenCode config
paths and recreates launchers/shortcuts including Desktop icons. Back up `data/`
first if you want an extra rollback point.

## Uninstall

Uninstall stops the local database, removes the RoleplayMCP entries/files from
OpenCode (with the usual timestamped backups), removes the app, launchers and
app shortcuts (including Desktop icons), and **preserves campaign data by
default**.

Linux and macOS:

```bash
curl -fsSL https://github.com/HazielMagallanes/RoleplayMCP/releases/latest/download/install.sh | sh -s -- --uninstall
```

Windows PowerShell:

```powershell
& ([scriptblock]::Create((irm https://github.com/HazielMagallanes/RoleplayMCP/releases/latest/download/install.ps1))) -Uninstall
```

Add `--purge` (Linux/macOS) or `-Purge` (Windows) to also delete the local data
directory. Without it, remove the printed data path manually when you no longer
need it. If OpenCode is running, quit it and retry (or pass `--force-running` on
Linux/macOS).

## Verify downloads manually

Release assets use stable platform names:

- `roleplaymcp-linux-x64.tar.gz` / `roleplaymcp-linux-arm64.tar.gz`
- `roleplaymcp-darwin-x64.tar.gz` / `roleplaymcp-darwin-arm64.tar.gz`
- `roleplaymcp-windows-x64.zip`

Each archive has a matching `.sha256` file. Linux/macOS:

```bash
sha256sum -c roleplaymcp-linux-x64.tar.gz.sha256
```

Windows PowerShell:

```powershell
Get-FileHash .\roleplaymcp-windows-x64.zip -Algorithm SHA256
Get-Content .\roleplaymcp-windows-x64.zip.sha256
```

If you unpack a bundle manually, run setup with the bundled runtime from the
unpacked directory:

```bash
ROLEPLAY_PACKAGED=1 ./node/bin/node ./scripts/opencode/cli.js setup
```

The desktop executable is `desktop/RoleplayMCP` on Linux,
`desktop/RoleplayMCP.exe` on Windows, and
`desktop/RoleplayMCP.app/Contents/MacOS/RoleplayMCP` on macOS.

The checksum detects corrupted or tampered downloads; it is not a substitute for
code signing. Release bundles are built on native GitHub Actions runners from
the tagged commit by [`.github/workflows/release.yml`](../.github/workflows/release.yml).

## Backups and troubleshooting

- Back up campaign data by stopping RoleplayMCP (`roleplaymcp stop`) and copying
  the whole data directory (`postgres/`, `runtime.json`, `media/`, `imports/`).
  Restore by stopping, replacing the data directory and starting again.
- Desktop app logs are in `<data-dir>/desktop.log`; database logs are in
  `<data-dir>/postgres.log`.
- If the desktop window does not render, verify WebKitGTK 4.1 is installed on
  Linux or that WebView2 is available on Windows, and check `desktop.log`.
- Linux may require installing the distribution's WebKitGTK 4.1 userland library
  when it is not already present on the desktop; the Node.js and PostgreSQL
  runtimes are always bundled.
- `roleplaymcp status` reports whether the database is not initialized, stopped
  or running and on which loopback port.
- If OpenCode setup is blocked, quit OpenCode completely and retry, or pass
  `--force-running`. Existing config is backed up before changes.
- The bundled PostgreSQL binaries come from `@embedded-postgres/*` platform
  packages; supported targets are Linux x64/arm64, macOS x64/arm64 and Windows
  x64. See `THIRD_PARTY_NOTICES.md` inside the release archive.

## Roadmap TODOs

- Configure more MCP agents automatically: Claude Code, Codex CLI, Cursor and
  Windsurf.
- Code-sign and notarize Windows and macOS release archives.
- Add desktop auto-update support and optional native desktop integrations.
