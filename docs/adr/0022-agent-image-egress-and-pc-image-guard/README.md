# 0022 — Agent image egress and PC image guard

- **Status:** Partially superseded by [0025](../0025-user-controlled-image-host-allowlist/README.md)
- **Date:** 2026-12-13
- **Related:** [0003](../0003-media-pipeline/README.md), [0017](../0017-agent-filesystem-and-network-scope/README.md)

## Context

The OpenCode Roleplay agent allows `roleplay_*` tools while `webfetch` and
`websearch` require `ask`. `image_attach` is one of those tools and performs a
server-side HTTPS fetch of a model-supplied URL. Untrusted transcript content can
therefore direct an unapproved fetch to an attacker-owned public host, carrying
data in the URL. Separately, `image_attach`/`image_remove` enforced the PC and
auto-art policies using fields the same agent could change through
`campaign_update` (`autoImagesEnabled`) and `character_update` (`role`).

The owner confirmed both as vulnerabilities.

## Decision

- Add `ROLEPLAY_IMAGE_ALLOWED_HOSTS` (exact hostnames or `*.example.com`).
  Agent-origin `imageUrl` and `pageUrl` fetches, including the extracted Open
  Graph image, must match the allowlist before any network request. Empty means
  deny; `imagePath` imports and web uploads are unaffected.
- Add explicit OpenCode `ask` rules for `roleplay_image_attach` and
  `roleplay_image_remove` after the broad `roleplay_*` allow.
- Remove `autoImagesEnabled` from the agent-facing `campaign_update` schema and
  move it to a user-only `updateCampaignSettings()` used by the web settings
  route.
- Add `characters.agent_images_blocked`, set on creation for PCs, backfilled for
  existing PCs, and set stickily whenever a character becomes a PC. Agent image
  attach/remove check the flag; the user web upload/delete path bypasses it.

## Consequences

- Agent remote image search is opt-in per host; defaults deny remote fetches.
- An agent cannot re-enable auto-art or reclassify a PC to remove its portrait.
- The user can still upload and delete PC portraits through the authenticated web
  UI. A future PC-to-NPC conversion that wants to re-enable agent art needs an
  explicit user-only action to clear the flag.

## Alternatives considered

- Per-call UI approval queue: stronger binding but a larger feature; the host
  allowlist plus OpenCode `ask` gives a deterministic control now.
- Removing agent `role` changes entirely: would break import corrections; the
  sticky flag protects the image policy without blocking classification edits.
- Comparing media origin only: protects user uploads but still lets an agent
  attach art to a PC after a role flip.
