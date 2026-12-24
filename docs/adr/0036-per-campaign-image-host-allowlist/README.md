# 0036 — Per-campaign editable image host allowlist

- **Status:** Accepted
- **Date:** 2026-12-24
- **Related:** [0025](../0025-user-controlled-image-host-allowlist/README.md), [0022](../0022-agent-image-egress-and-pc-image-guard/README.md)

## Context

ADR 0025 kept `ROLEPLAY_IMAGE_ALLOWED_HOSTS` as the deployment-wide default
allowlist and added the per-campaign `allowAnyImageHost` bypass with a
confirmation and persistent warning. However, users could not add specific
domains from the codex settings menu: the only in-app control was the broad
bypass checkbox, which was easy to miss in the theme sidebar. Editing the
server environment was required to allow individual hosts, which is especially
awkward in the self-contained packaged app.

## Decision

- Add a per-campaign, user-only `imageAllowedHosts: string[]` setting stored in
  `campaigns.image_allowed_hosts` (`jsonb`, default `[]`, migration `0013`).
- Validate host entries with one shared contract helper for both the environment
  allowlist and campaign settings: trim and lowercase on persistence, allow exact
  hostnames or `*.example.com` wildcards, reject schemes/paths/blank entries and
  malformed dotted labels, cap each entry at 253 characters and each campaign
  list at 50 entries, and deduplicate.
- When `allowAnyImageHost` is false, the effective allowlist is the union of
  `ROLEPLAY_IMAGE_ALLOWED_HOSTS` and the campaign's `imageAllowedHosts`. When
  `allowAnyImageHost` is true it still bypasses only the hostname allowlist;
  HTTPS-only downloads, public-address DNS pinning, redirect revalidation and
  rejection of private, loopback and link-local targets stay unchanged.
- Keep all image policy fields user-only: `PATCH /api/campaigns/:campaign/settings`
  accepts partial updates for `autoImagesEnabled`, `allowAnyImageHost` and
  `imageAllowedHosts`; the agent-facing `campaign_update` schema omits them.
  Enabling the bypass keeps its warning log; updating the list logs only the
  campaign and host count, never hostnames or campaign prose.
- Move image settings into a dedicated **Images** panel on the main Settings
  page (not the theme sidebar). It provides an immediate add/remove host list
  editor with inline validation (adds are saved right away and use the
  normalized list), the automatic-art toggle, and the existing confirmation +
  persistent security warning for allowing any public host (including that the
  campaign host list is ignored while the bypass is active).
- Update English/Spanish UI strings, API/OpenAPI contracts, MCP instructions and
  docs; keep 100% per-file coverage across contracts, core, web and UI.

## Consequences

- Users can allow specific image domains per campaign from the UI without
  editing environment variables or restarting, while deployment-wide defaults
  still apply.
- The broad bypass remains available but explicit: confirmation on enable,
  persistent warning while active, and security/SSRF guards unchanged.
- The agent still cannot change any image policy setting, and campaign settings
  updates keep partial-update semantics.
- Campaign rows gain a default-empty JSONB column; existing campaigns upgrade
  cleanly with no behavior change until hosts are added or the bypass is enabled.
