# MCP tools

The server name in OpenCode is `roleplay`, so tools appear as
`roleplay_<name>` (or grouped under Code Mode). Every tool accepts an optional
`campaign` (slug, name or id). When omitted, `ROLEPLAY_DEFAULT_CAMPAIGN` is used;
if there is exactly one campaign it is selected automatically; multiple
campaigns without a default produce an ambiguity error with candidates.

Character, faction, item and skill arguments accept a **name or id**. Exact
case-insensitive names and character aliases are resolved; ambiguous names return
candidate IDs.

## Campaign & context

| Tool                 | Purpose                                                                                           |
| -------------------- | ------------------------------------------------------------------------------------------------- |
| `campaign_create`    | Create a campaign with setting, premise, in-world date and optional palette                       |
| `campaign_list`      | List campaigns and their current world date                                                       |
| `campaign_update`    | Update metadata, premise, world date, rolling `story_so_far`; user-only settings are not writable |
| `campaign_context`   | Session loader: world state, PCs, key NPCs, factions, recent scenes, latest turn, counts          |
| `campaign_set_theme` | Apply a preset or custom palette; validates contrast                                              |
| `world_time_set`     | Set in-world year/date label/time of day                                                          |
| `world_get`          | Read all world-state sections                                                                     |
| `world_set_section`  | Upsert one Markdown world section; pass `key` or `id` to update or rename an existing section     |

## Characters

| Tool               | Purpose                                                                            |
| ------------------ | ---------------------------------------------------------------------------------- |
| `character_create` | Create a PC or NPC; NPCs get an image-search hint, PCs a placeholder               |
| `character_get`    | Full sheet: bio, stats, skills, inventory, factions, relationships, recent history |
| `character_update` | Update bio/status/aliases/tags/importance                                          |
| `character_list`   | Compact, filterable, cursor-paginated list                                         |

## Relationships

| Tool                | Purpose                                                                      |
| ------------------- | ---------------------------------------------------------------------------- |
| `relationship_set`  | Upsert a directed character relationship with kind, affinity, trust, notes   |
| `relationship_list` | List edges with `limit`/`cursor`, optionally for one character and direction |

## Events

| Tool           | Purpose                                                                            |
| -------------- | ---------------------------------------------------------------------------------- |
| `event_record` | Record a curated scene, milestone or session; accepts `clientEventId` for retries  |
| `event_list`   | Timeline; turns hidden by default, filters by character/faction/kind/text          |
| `event_update` | Correct an event by id (title, summary, details, date, location, importance, tags) |

## Turn persistence

| Tool          | Purpose                                                                                                            |
| ------------- | ------------------------------------------------------------------------------------------------------------------ |
| `turn_commit` | Atomic, retry-safe save point: hidden turn event + stats/inventory/skills/relationships/faction/world/time changes |

`turn_commit` always writes kind `turn`; use `event_record` for curated
scene/milestone/session events. Its changes are typed operations:

- `stat` — absolute value or delta, optional max/notes;
- `inventory` — absolute quantity or delta, equipped/notes;
- `skill` — mastery or delta, rank/notes;
- `relationship` — kind and absolute/delta affinity and trust;
- `factionReputation` — standing and notes;
- `faction` — influence, status, current agenda;
- `characterStatus` — status/summary;
- `worldSection` — upsert Markdown;
- `time` — world year/date label/time of day.

Do not duplicate the same delta through a domain tool and `turn_commit`.
`turn_commit` accepts an optional `clientTurnId`; retries with the same id (or the
same session id plus payload) return the original event without applying changes
twice. The payload fingerprint is independent of how the campaign is referenced.
Without a session id, identical payloads are deduplicated for five minutes; pass
`clientTurnId` for longer-lived or stateless HTTP retries. Changes are capped at
200 operations and a 64 KB serialized payload. `event_record` accepts
`clientEventId` for retry-safe curated events.

## Stats

| Tool           | Purpose                                                                  |
| -------------- | ------------------------------------------------------------------------ |
| `stats_define` | Define stats; omitted range/default/order fields are preserved on update |
| `stats_set`    | Set absolute character values/max values; idempotent                     |
| `stats_adjust` | Apply clamped deltas (damage, healing, resources)                        |

Stat values, bounds, defaults and deltas accept safe integer numbers or decimal
strings within the signed 64-bit range (`-9223372036854775808` to
`9223372036854775807`). Responses serialize stat values and bounds as canonical
decimal strings; `turn_commit` stores the same canonical strings in its change
payload.

## Skills

| Tool           | Purpose                                               |
| -------------- | ----------------------------------------------------- |
| `skill_create` | Create a skill with emoji icon, category, description |
| `skill_update` | Update skill metadata                                 |
| `skill_list`   | Catalog with holders and mastery (limit/cursor)       |
| `skill_assign` | Assign a skill and set mastery 0–100 absolutely       |
| `skill_adjust` | Apply a mastery delta (-100..100); not idempotent     |

## Items & inventory

| Tool               | Purpose                                                       |
| ------------------ | ------------------------------------------------------------- |
| `item_create`      | Create an item with type, rarity, icon, modifiers, lore       |
| `item_update`      | Update item metadata                                          |
| `item_list`        | Catalog with holders and filters (limit/cursor)               |
| `inventory_add`    | Give an item to a character; `equipped` can be set or cleared |
| `inventory_remove` | Remove a stack or decrement quantity                          |
| `inventory_list`   | Read a character's inventory                                  |

## Factions

| Tool                     | Purpose                                                                     |
| ------------------------ | --------------------------------------------------------------------------- |
| `faction_create`         | Create a faction with ideology, goals, agenda, resources, influence, emblem |
| `faction_update`         | Update faction metadata/status/influence                                    |
| `faction_get`            | Full faction sheet plus related events                                      |
| `faction_list`           | Compact list with influence/standing (limit/cursor)                         |
| `faction_member_set`     | Upsert membership, rank, active/former status                               |
| `faction_relation_set`   | Directed faction-to-faction stance                                          |
| `faction_reputation_set` | Faction standing toward a character (especially PC)                         |

## Images

| Tool           | Purpose                                                                                          |
| -------------- | ------------------------------------------------------------------------------------------------ |
| `image_attach` | Attach art from URL/page/file to NPC, faction, item or skill; records source/credit; rejects PCs |
| `image_remove` | Remove a non-PC image and revert to placeholder/icon                                             |

The server does not call Google itself. If the campaign has
`autoImagesEnabled` on and either `allowAnyImageHost` is enabled or the host is
listed in the campaign's `imageAllowedHosts` or `ROLEPLAY_IMAGE_ALLOWED_HOSTS`
(the union of both), the agent uses its own web/image search tool, then passes a
direct image URL (or source page) to `image_attach`; the server rejects
agent-origin attachments when the setting is off or the host is not permitted.
Private, loopback and link-local addresses are always rejected. Empty allowlists
deny remote agent fetches by default; local `imagePath` files under
`ROLEPLAY_IMPORT_DIR` and user uploads are unaffected. The OpenCode agent asks
for approval on `roleplay_image_attach`/`roleplay_image_remove`.

`autoImagesEnabled`, `allowAnyImageHost` and `imageAllowedHosts` are user
settings; `campaign_update` cannot change any of them. The Images panel in the
Settings UI edits the campaign host allowlist with immediate add/remove,
requires confirmation before enabling the host bypass and shows a persistent
warning while it is on (including that the campaign host list is ignored).
Characters created as PCs, or later made a PC, keep an immutable agent-image
block even if their role is changed again; the web upload/delete path remains
the only way to manage a PC portrait. Recommended flow: search once per newly
created entity, verify the result, attach with attribution; if search fails,
keep the placeholder.

## Prompts

| Prompt                   | Purpose                                                                           |
| ------------------------ | --------------------------------------------------------------------------------- |
| `new_campaign`           | Guided world/PC/stat/skill/item/faction setup                                     |
| `start_session`          | Load context, recap, ask where to resume                                          |
| `end_session`            | Commit outstanding state, record session event, update rolling story/open threads |
| `import_from_transcript` | Extract canon from a chatbot transcript and import it in stages                   |

## Tool annotations

Every tool advertises all four MCP annotation hints as explicit booleans:
`readOnlyHint`, `destructiveHint`, `idempotentHint` and `openWorldHint`.

- `readOnlyHint: true` marks list, get and context tools.
- `destructiveHint: true` marks `image_remove` and `inventory_remove`, which
  remove stored data.
- `idempotentHint: true` marks reads, absolute updates/sets/assignments,
  `turn_commit` retries and `image_remove`; creates, deltas, `event_record`,
  `image_attach`, `inventory_add` and `inventory_remove` are non-idempotent.
- `openWorldHint: true` marks only `image_attach`, which may fetch remote images
  or pages; all other tools operate on local database or imported files.

## Response conventions

Tools return a short text summary plus `structuredContent` and declare a
per-tool `outputSchema`, so clients can discover and validate the result fields.
Read tools are bounded: list tools use `limit`/`cursor`, and detail sheets cap
large child collections (200 relationships, 500 members/reputations/inventory
entries and 200 world sections) so one response cannot grow without limit.
`campaign_context`, event pages, item/skill lists and the overview also preview
long prose (for example `eventDetails`, `characterText`,
`worldSectionContent`, `description` and `lore`) and add the field name to
`truncated`. Detail and update tools keep the full text. Use `character_get`,
`faction_get`, `world_get` or paginated lists for depth. Errors are actionable
and include candidate names/IDs when resolution is ambiguous.

Logs go to stderr (stdout stays clean for stdio JSON-RPC) and never contain
campaign prose.
