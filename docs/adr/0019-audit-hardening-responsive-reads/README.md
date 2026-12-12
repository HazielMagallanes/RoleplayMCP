# 0019 — Audit hardening: partial stat updates, bounded responses, media errors and installer safety

- **Status:** Accepted
- **Date:** 2026-12-12
- **Related:** [0016](../0016-media-prune-grace-and-locking/README.md), [0018](../0018-audit-hardening/README.md)

## Context

A read-only audit of the ADR-0018 tree found no critical or high-severity
issues, but identified several hardening and maintainability gaps:

- media upload/attach wrapped every non-`AppError`, including Drizzle database
  errors, as a `400` with the raw error message;
- `stats_define` materialized schema defaults and rewrote every column on
  conflict, so a partial update silently reset defaults, ordering and prose;
- row caps limited collections but not response bytes, and long text fields
  could still produce multi-megabyte `campaign_context`, event, item and skill
  responses;
- the in-memory rate limiter swept every bucket once the map reached 1,000
  entries, making new clients increasingly expensive;
- the OpenCode installer replaced config files with default permissions,
  replaced symlinks with regular files, and did not roll back removed paths;
- prune could delete a media row between upload selection and attachment, and
  the CLI count included both rows and directories;
- search filters treated `%`/`_` as wildcards and character/item filters were
  case-sensitive while faction filters were not;
- several query patterns lacked indexes, API boundary fields were unbounded,
  and a few UI labels/status markers were not accessible or localized.

## Decision

- **Media errors:** only image decoding/validation errors become `400`s; database
  and filesystem failures propagate to the HTTP/MCP error boundary, preserving
  the `503` lock-timeout mapping and log sanitization. Upload attachment
  re-checks the media row under the reference lock and returns a retryable
  `CONFLICT` if prune removed it.
- **Stat definitions:** range/default/order fields are optional inputs. Omitted
  fields are preserved on update and defaulted only on insert. All definitions
  in one batch must resolve to the same campaign. Stat normalization is shared
  by `turn_commit` and the domain stat tools.
- **Bounded text:** list/context read models preview long prose with an explicit
  `truncated` marker (`eventDetails`, `characterText`, `worldSectionContent`,
  `description`, `lore`); detail and update paths keep full text. Event pages
  expose an additive `truncated` array.
- **Rate limiting:** a fixed-window `RateLimiter` sweeps expired buckets at a
  bounded interval and trims in batches at the memory cap instead of scanning
  the whole map for every new key.
- **Installer:** config writes preserve the target mode (default `0600`) and
  follow symlinks, temporary files use `wx`, and removed paths are moved to a
  backup and restored on rollback.
- **Media maintenance:** prune reports row removals once, not once per row and
  directory; media metadata is filled when a shared content row lacks
  attribution.
- **Queries:** campaign resolution returns only the reference columns; detail,
  shell and context reads select the fields they actually need. Add indexes for
  campaign relationship lists, media storage keys, stat range checks and the
  lowercased status/type/rarity filters; escape LIKE metacharacters and normalize
  filter case.
- **Boundaries and UI:** multipart entity/campaign fields and session tokens are
  length-bounded, API tokens are trimmed, token comparison uses fixed-size
  digests, config files keep their mode, member status is announced to screen
  readers, truncated collection labels are localized, and storage access is
  guarded.
- **Dependencies/quality gates:** remove `--passWithNoTests` from packages with
  real suites and remove dead exports introduced by earlier iterations.

## Consequences

- A partial stat update no longer destroys existing definitions; agents must
  send a complete range change only when they intend to replace it.
- HTTP and MCP responses remain row-bounded and now also limit the most
  expensive text fields; agents can request full detail through the dedicated
  detail tools.
- Media uploads return a retryable conflict instead of an FK error when prune
  wins a race.
- Installer changes preserve user config permissions and dotfile symlinks, and
  failed installs restore previously removed files.
- Search filters are literal and case-insensitive; expression indexes keep those
  filters efficient.
- The API surface remains backward compatible: new metadata is additive and
  optional.

## Alternatives considered

- **Wrapping all upload errors as `400`:** rejected because it hides transient
  database failures and exposes SQL/parameter text.
- **Keeping full stat-definition replacement:** rejected because the tool is
  described as define-or-update and agents naturally send partial updates.
- **Dropping long text from list responses entirely:** rejected because existing
  clients read `description`/`details`; previews plus markers preserve shape.
- **A global response-size middleware:** rejected because truncating serialized
  JSON is error-prone; read models know which fields are previewable.
- **Restoring removed paths by copying instead of renaming:** rejected because
  directories and symlinks need their original identity preserved.
