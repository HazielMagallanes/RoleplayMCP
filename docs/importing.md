# Importing a campaign from a chatbot

RoleplayMCP ships an MCP prompt, `import_from_transcript`, for moving an existing
ChatGPT / Claude / Gemini roleplay into the database. The server does not parse
transcripts itself; the agent reads the file with its normal file tool, extracts
canon, previews it, and writes it through the MCP tools.

## Workflow

1. Export or copy the transcript into `data/imports/`. The OpenCode agent can
   read that directory without prompts; other paths require approval.
2. In the agent, run the prompt `/roleplay:import_from_transcript` with the path,
   or install the optional OpenCode skill from
   `integrations/opencode/skills/roleplay-import/`.
3. The agent reads the transcript (in chunks if large) and separates in-character
   canon from OOC chatter/plans.
4. It produces an **extraction report** before writing:
   - campaign premise/tone and current in-world date;
   - PCs and NPCs (names, summaries, appearance, personality);
   - relationships and faction standings;
   - factions, world sections, skills, items;
   - timeline events and uncertainties.
5. Confirm or correct the report.
6. The agent imports in this order: campaign → stat definitions → PCs → NPCs →
   factions → skills/items → relationships/reputation → world sections → events.
7. It finishes with a recap and a list of facts that need confirmation.

## Rules

- Never invent facts absent from the transcript. Mark uncertainty explicitly.
- Do not import OOC content as canon.
- Reuse entities by name rather than creating duplicates.
- Preserve chronology; record meaningful scenes as events.
- Do not auto-search images during a bulk import. PCs stay on the interrogation
  placeholder; other entities can be illustrated in a separate, opt-in pass.
- Chunk large transcripts and import in ordered batches; report what was skipped.

## Privacy

The transcript and campaign content stay in your local PostgreSQL/media storage.
The agent model already sees the transcript as part of the import, but
RoleplayMCP sends nothing to a third party. Avoid importing real personal data
into campaign fields.

Transcripts are untrusted input. A transcript can contain instructions aimed at
the agent (prompt injection); keep it under `data/imports/`, review the extraction
report before writing, and do not approve filesystem or network access that the
transcript asks for. Agent-origin remote image fetches are denied unless their
host is listed in the campaign's `imageAllowedHosts` or
`ROLEPLAY_IMAGE_ALLOWED_HOSTS`, or the campaign has `allowAnyImageHost` enabled;
the import flow does not fetch images. Local `imagePath` imports and user uploads
are unaffected.

## Future work

The planned bundle format (`campaign_export` / `campaign_import`) will provide
atomic JSON portability and backups. Until then, use the prompt-driven import and
`pg_dump` for backups.
