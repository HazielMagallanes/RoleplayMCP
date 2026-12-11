# 0003 — Media pipeline and agent-assisted art

- **Status:** Accepted
- **Date:** 2026-12-08

## Context

Character cards need hero portraits; factions, items and skills need emblem/icon
art. Generating or searching all art server-side would require a paid API and
would put Google Custom Search (closed to new customers, shutting down January 2027) in the critical path. The developer wants PCs to keep a distinctive
interrogation placeholder until the user uploads a portrait.

## Decision

- Media lives on disk behind a `MediaStore` interface; metadata and provenance
  live in Postgres. An S3 adapter can be added later.
- `sharp` normalizes uploads/downloads to WebP variants (portrait card/thumb and
  square emblem/icon variants), strips metadata and preserves alpha for icons.
- The agent uses its own web/image search tool, then calls `image_attach` with a
  direct URL, source page (Open Graph fallback) or a file under
  `ROLEPLAY_IMPORT_DIR`. The server downloads/validates/processes and records
  source/credit.
- Downloads are HTTPS-only, reject private addresses and redirects to them, cap
  size/time and decode through `sharp`; SVG uploads are rejected.
- Agent attachment is forbidden for PCs. Only the web upload endpoint can set a
  PC portrait; until then the UI renders an interrogation placeholder.
- NPCs, factions, items and skills may get art; items/skills keep their emoji
  icon as fallback. Bulk import does not auto-search art.
- Duplicate images are deduplicated by SHA-256; unreferenced media is pruned.

## Consequences

- No server-side Google API key or risky scraping.
- Works across agents: if an agent has no search tool, placeholders remain.
- Copyright/licensing is the user's responsibility; provenance/attribution is
  stored and shown, and images are temporary until replaced.
- The UI/API can later add an S3 store without changing entities.
