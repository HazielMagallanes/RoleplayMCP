# 0037 — Tauri desktop app as the default UI

- **Status:** Accepted
- **Date:** 2026-12-25
- **Related:** [0035](../0035-self-contained-packaged-installer/README.md), [0025](../0025-user-controlled-image-host-allowlist/README.md)

## Context

The packaged app previously launched a local Node web server and opened the
system browser. The next release makes the codex a native desktop application
while keeping browser hosting available only as an explicit deployment mode for
advanced users. Performance matters from startup: the UI should appear
immediately while the bundled Node/PostgreSQL backend boots, and the Node
sidecar should not serve desktop static assets or load docs-only modules during
normal startup.

## Decision

- Ship a Tauri 2 desktop app (`packages/desktop`) whose `frontendDist` is the
  built React UI. Rust resolves the bundled Node, API entry, migrations and
  per-user data directory from the installed layout, reserves an ephemeral
  loopback port and spawns the Node API sidecar in desktop mode
  (`ROLEPLAY_DESKTOP=1`). The UI is injected with the loopback API base URL and
  media URLs resolve through the same helper.
- Desktop API mode serves only API/media/MCP routes (no static UI), adds exact
  Tauri-origin CORS/preflight and accepts those origins for mutation checks.
  Ordinary web mode keeps existing same-origin/security behavior and serves the
  UI/docs.
- Keep the browser deployment explicit: `roleplaymcp web [--port] [--open]`
  runs the web/server UI mode; `roleplaymcp start` launches the desktop app.
  Shared React UI, contracts, core services, MCP and API remain one codebase.
- Security: Tauri exposes no broad IPC/filesystem/shell permissions; navigation
  is restricted to app URLs, external HTTP(S) links open in the system browser,
  and no other schemes are allowed. The desktop sidecar strips
  `ROLEPLAY_API_TOKEN`/`ROLEPLAY_OPEN_BROWSER`; token auth remains for web
  hosting. Tauri app/module CSP restricts connect/img sources to self + loopback,
  and desktop API mode serves `/media/*` with
  `Cross-Origin-Resource-Policy: cross-origin` so the embedded `tauri://localhost`
  UI can load images from the loopback sidecar without weakening web mode.
- Performance: Tauri window opens from embedded assets before the sidecar is
  ready; UI session discovery retries while the sidecar boots; Scalar docs
  loading is deferred until `/api/docs` is requested; release Cargo profile uses
  LTO/size optimization; desktop logs expose startup timing; benchmark the
  sidecar startup and UI bundle budgets as part of release validation.
- Lifecycle: single-instance focus, basic editable menu, external navigation
  handling, logs under `<data-dir>/desktop.log` without campaign prose/tokens,
  graceful sidecar stop on app exit while the PostgreSQL daemon remains for
  OpenCode. Installers create native desktop shortcuts/launchers and package
  the Tauri binary/app bundle in existing release archives.

## Consequences

- Default users get a desktop window with no system browser or terminal
  required; explicit web hosting remains documented in `docs/web-hosting.md`.
- Linux desktop releases require the system WebKitGTK 4.1 runtime; Windows uses
  WebView2 and macOS WKWebView. Node.js and PostgreSQL remain bundled per user.
- Unsigned package warnings remain until code signing/notarization is
  configured; auto-updater/native tray/dialogs remain future work.
- Existing JS API/UI/E2E tests stay shared; new Rust unit tests and CI desktop
  job verify the desktop boundary, and the release workflows build all five
  native targets.
