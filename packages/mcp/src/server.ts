import type { AppConfig, Database, LocalMediaStore, Logger } from "@roleplay/core";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ToolContext } from "./context.js";
import { toolOutputSchemas } from "./outputs.js";
import { registerPrompts } from "./prompts.js";
import { registerCampaignTools } from "./tools/campaigns.js";
import { registerCharacterTools } from "./tools/characters.js";
import { registerEventTools } from "./tools/events.js";
import { registerFactionTools } from "./tools/factions.js";
import { registerImageTools } from "./tools/images.js";
import { registerItemTools } from "./tools/items.js";
import { registerRelationshipTools } from "./tools/relationships.js";
import { registerSkillTools } from "./tools/skills.js";
import { registerStatTools } from "./tools/stats.js";
import { registerTurnTools } from "./tools/turn.js";
import { registerWorldTools } from "./tools/world.js";

export const SERVER_INSTRUCTIONS = `You are the persistent memory for a tabletop-style roleplay campaign. The RoleplayMCP server owns canonical state; the conversation is not the database.

WORKFLOW
- At session start call campaign_context. Use the returned world date, world sections, PCs, key NPCs, factions, recent scenes and latest turn.
- During play, whenever fiction changes, call turn_commit ONCE before ending the turn. Include a 1-2 sentence summary, participants, in-world time if it changed, and all state deltas (stats, inventory, skills, relationships, faction reputation/influence, character status, world sections, time). No uncommitted state changes.
- Do not duplicate a delta in turn_commit and a domain mutation tool.
- Use event_record for curated scenes, milestones and session summaries. turn_commit writes hidden turns; the UI filters them out of the main timeline.
- Use turn_commit's "time" op or world_time_set when time passes. Use world_set_section for current world state, agendas and open threads.
- Update relationships when their kind, affinity, trust or notes meaningfully change. Update faction reputation/agenda when the story changes them.
- Keep summaries concise. Put long prose in details. Never invent a fact you can look up; prefer names or ids from the database.

IMAGES
- After creating an NPC, faction, item or skill without art, check campaign.autoImagesEnabled. If enabled and (campaign.allowAnyImageHost is true or the image host is allowed by campaign.imageAllowedHosts or ROLEPLAY_IMAGE_ALLOWED_HOSTS), use your web/image search tool to find a suitable image, verify it matches, then call image_attach with entityType, entity, imageUrl (or pageUrl), sourceUrl and credit. Private, loopback and link-local hosts are always rejected. One search per entity; if results are poor, the host is not allowed, or search fails, leave the placeholder and say so.
- Never attach or generate an image for a player character. PCs keep the interrogation placeholder until the user uploads a portrait in the web UI.
- Never auto-fetch images during a bulk transcript import.

STYLE
- Ask before inventing campaign-defining facts. The user is the authority on the setting.
- Do not dump raw JSON in narration; use tools quietly and narrate.
- Theme changes are optional; use campaign_set_theme only when the campaign's mood or genre calls for it, and keep contrast accessible.`;

export interface CreateRoleplayServerOptions {
  db: Database;
  config: AppConfig;
  logger: Logger;
  mediaStore: LocalMediaStore;
}

export function createRoleplayServer(options: CreateRoleplayServerOptions): McpServer {
  const server = new McpServer(
    {
      name: "roleplay",
      version: "0.3.0",
    },
    {
      instructions: SERVER_INSTRUCTIONS,
    },
  );

  // Resolve the field contract from the central registry so every registerTool
  // call gets a real, discoverable output schema without repeating it 40 times.
  // Fail at startup instead of silently exposing an empty output contract.
  const registerTool = server.registerTool.bind(server);
  server.registerTool = ((
    name: string,
    config: { outputSchema?: unknown } & Record<string, unknown>,
    callback: unknown,
  ) => {
    const outputSchema = config.outputSchema ?? toolOutputSchemas[name];
    if (!outputSchema) throw new Error(`Missing output schema for MCP tool "${name}".`);
    return (registerTool as (...args: unknown[]) => unknown)(
      name,
      { ...config, outputSchema },
      callback,
    );
  }) as typeof server.registerTool;

  const context: ToolContext = {
    db: options.db,
    config: options.config,
    logger: options.logger,
    mediaStore: options.mediaStore,
  };

  registerCampaignTools(server, context);
  registerWorldTools(server, context);
  registerCharacterTools(server, context);
  registerRelationshipTools(server, context);
  registerEventTools(server, context);
  registerStatTools(server, context);
  registerSkillTools(server, context);
  registerItemTools(server, context);
  registerFactionTools(server, context);
  registerImageTools(server, context);
  registerTurnTools(server, context);
  registerPrompts(server);

  return server;
}
