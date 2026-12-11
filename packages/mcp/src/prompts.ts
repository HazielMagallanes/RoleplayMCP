import { referenceSchema } from "@roleplay/contracts";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";

export function registerPrompts(server: McpServer): void {
  server.registerPrompt(
    "new_campaign",
    {
      title: "Set up a new roleplay campaign",
      description:
        "Guided creation of a campaign: setting, stat system, player character, starting world state, skills, items and factions.",
      argsSchema: {
        premise: z.string().trim().max(5_000).optional().describe("Optional starting idea"),
      },
    },
    ({ premise }) => ({
      messages: [
        {
          role: "user",
          content: {
            type: "text",
            text: `Set up a new roleplay campaign in the RoleplayMCP database.

${premise ? `Starting idea: ${premise}\n` : ""}
Work step by step and confirm with me before inventing details:

1. Ask for or confirm: campaign name, genre, tone, premise, and the in-world date (year, calendar label, time of day).
2. Propose a compact stat system appropriate to the setting (keys, names, ranges, default values). Do not assume D&D unless I choose it.
3. Create the campaign with campaign_create, including a palette only if you have a strong genre-appropriate suggestion.
4. Create the player character with character_create (role: "pc"), including name, appearance, personality and backstory. PCs keep the interrogation placeholder until I upload a portrait.
5. Define stats with stats_define, then set the PC's starting values with stats_set.
6. Create starting skills and items, then assign them with skill_assign and inventory_add.
7. Create 3-6 world sections with world_set_section: current situation, factions/forces, places, open threads, etc.
8. Create 1-3 starting factions with faction_create if the setting calls for them.
9. Start the first scene only after I confirm.

Do not fabricate facts I have not given you. Ask concise questions instead.`,
          },
        },
      ],
    }),
  );

  server.registerPrompt(
    "start_session",
    {
      title: "Start or resume a roleplay session",
      description: "Load the campaign context, recap what happened, and ask where to resume.",
      argsSchema: {
        campaign: referenceSchema.optional().describe("Campaign slug, name or id"),
      },
    },
    ({ campaign }) => ({
      messages: [
        {
          role: "user",
          content: {
            type: "text",
            text: `Start or resume the roleplay session${campaign ? ` for campaign "${campaign}"` : ""}.

1. Call campaign_context and read the world date, world sections, PC sheet, key NPCs, factions and recent scenes.
2. Give me a concise recap (do not dump raw JSON).
3. Tell me the current in-world date, where we are, and the open threads.
4. Ask where I want to resume.

Do not narrate a new scene yet.`,
          },
        },
      ],
    }),
  );

  server.registerPrompt(
    "end_session",
    {
      title: "Wrap up a roleplay session",
      description:
        "Record a session summary, update the rolling story and open threads, and commit outstanding state.",
      argsSchema: {
        campaign: referenceSchema.optional().describe("Campaign slug, name or id"),
      },
    },
    ({ campaign }) => ({
      messages: [
        {
          role: "user",
          content: {
            type: "text",
            text: `Wrap up this roleplay session${campaign ? ` for campaign "${campaign}"` : ""}.

1. Call campaign_context and review what happened in this session.
2. Commit any outstanding state changes with turn_commit.
3. Record a session event with event_record (kind: "session") containing a concise summary of the session.
4. Update campaign.story_so_far with campaign_update, folding in this session rather than appending an endless log.
5. Update the "Open threads" world section with unresolved hooks.
6. Update important relationships, faction agendas and reputations that changed.
7. Report a short bullet list of what changed and what remains open.

Do not invent events that did not happen.`,
          },
        },
      ],
    }),
  );

  server.registerPrompt(
    "import_from_transcript",
    {
      title: "Import a campaign from a chatbot transcript",
      description:
        "Read a ChatGPT/Claude/Gemini roleplay transcript, extract canon, preview it, and persist it in stages.",
      argsSchema: {
        transcriptPath: z
          .string()
          .trim()
          .min(1)
          .max(4_096)
          .describe("Path to the exported or pasted transcript file"),
        campaignName: z
          .string()
          .trim()
          .min(1)
          .max(200)
          .optional()
          .describe("Optional name for the imported campaign"),
      },
    },
    ({ transcriptPath, campaignName }) => ({
      messages: [
        {
          role: "user",
          content: {
            type: "text",
            text: `Import an existing roleplay from the transcript at:
${transcriptPath}

${campaignName ? `The new campaign should be named "${campaignName}".\n` : ""}Follow this process:

1. Read the transcript with your file tool. If it is very large, process it in chronological chunks.
2. Separate in-character canon from out-of-character chatter, plans and meta discussion. Do not import OOC content as canon.
3. Extract: campaign premise and tone, current in-world date, PC(s), NPCs, relationships, world state, factions, events, skills, items and stats. Mark uncertain facts instead of inventing them.
4. Show me an extraction report first: campaign summary, cast, timeline count, unresolved ambiguities. Ask before filling gaps.
5. Create the campaign with campaign_create, then import in this order: stat definitions, PCs, NPCs, factions, skills, items, relationships, world sections, events. Use names consistently and reuse entities instead of duplicating them.
6. Preserve chronology and shared history; record meaningful scenes as events. Do not auto-fetch images during a bulk import. PCs keep the interrogation placeholder.
7. After import, give me a compact recap and a list of anything that still needs my confirmation.

If the transcript is ambiguous about stats, use a small freeform set and say so rather than forcing a system.`,
          },
        },
      ],
    }),
  );
}
