# 0025 — User-controlled image host allowlist

- **Status:** Accepted; extended by [0036](../0036-per-campaign-image-host-allowlist/README.md)
- **Date:** 2026-12-19
- **Related:** [0003](../0003-media-pipeline/README.md), [0017](../0017-agent-filesystem-and-network-scope/README.md), [0022](../0022-agent-image-egress-and-pc-image-guard/README.md)

## Context

ADR 0022 made agent-origin remote image fetches deny-by-default through
`ROLEPLAY_IMAGE_ALLOWED_HOSTS`. That remains the right default, but a local user
who wants the agent to use public art from hosts they did not enumerate had no
supported path except editing the environment. Allowing arbitrary local or
private destinations would weaken the SSRF protection, and a global bypass would
affect every campaign at once.

## Decision

- Keep `ROLEPLAY_IMAGE_ALLOWED_HOSTS` as the global default. Empty still denies
  remote agent images.
- Add a per-campaign user-only setting `allowAnyImageHost` (default `false`).
  New campaigns start with the allowlist enforced.
- Only the web settings route can change it. The agent-facing `campaign_update`
  schema continues to omit both image-policy fields, so an MCP caller cannot
  disable its own egress restriction.
- When enabled, `attachImage` treats the effective hostname allowlist as absent.
  The download layer still requires HTTPS, rejects credentials, resolves and
  pins public addresses, and rejects private, loopback, link-local and
  non-public ranges; redirects are re-checked.
- The settings UI requires a confirmation when enabling the bypass and shows a
  persistent warning while it is on. Enabling is logged as a warning without
  user identity.
- Campaign summaries and context expose the setting so the agent knows when any
  public HTTPS host is permitted.
- The settings PATCH is a partial update: changing one image setting preserves
  the other.

## Consequences

- Users can opt in to any public HTTPS host per campaign without editing the
  environment or restarting.
- The default remains deny-by-default and the SSRF guard is unchanged. The
  weakened control is only the hostname allowlist, and it is explicit, scoped
  to one campaign, user-only and logged.
- The agent knows when the campaign permits any public host; the user sees the
  advisory whenever the bypass is enabled.
- Tests cover default deny, the opt-out path, private-address rejection with no
  allowlist, partial settings updates and the agent-facing schema omission.

## Alternatives considered

- Global environment flag: simpler, but all campaigns share the bypass and the
  user gets no in-app advisory. Per-campaign matches `autoImagesEnabled`.
- Per-call UI approval queue: stronger binding but a larger feature; the
  explicit per-campaign opt-out plus the existing OpenCode `ask` rules is the
  smaller change.
- Allowing private/loopback hosts: would turn the feature into an SSRF primitive;
  rejected.
