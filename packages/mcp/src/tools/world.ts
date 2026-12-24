import { referenceSchema, worldSectionInputSchema } from "@roleplay/contracts";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { listWorldSections, setWorldSection } from "@roleplay/core";
import { z } from "zod";
import type { ToolContext } from "../context.js";
import { guarded, ok } from "./helpers.js";

export function registerWorldTools(server: McpServer, context: ToolContext): void {
  server.registerTool(
    "world_get",
    {
      title: "Get world state",
      description:
        "Read every world-state section (current situation, places, factions, open threads, etc.) for the campaign.",
      inputSchema: z.object({
        campaign: referenceSchema.optional(),
      }),
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    (args) =>
      guarded(context.logger, "world_get", async () => {
        const truncated: string[] = [];
        const sections = await listWorldSections(
          context.db,
          args.campaign,
          context.config.defaultCampaign,
          200,
          truncated,
        );
        return ok(`${sections.length} world section(s).`, {
          sections,
          ...(truncated.length > 0 ? { truncated } : {}),
        });
      }),
  );

  server.registerTool(
    "world_set_section",
    {
      title: "Set world section",
      description:
        "Create or replace a named world-state section (Markdown). Updating one section is preferred over rewriting the whole world state. Pass id to rename without changing its key, or key to target a key.",
      inputSchema: worldSectionInputSchema,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    (args) =>
      guarded(context.logger, "world_set_section", async () => {
        const section = await setWorldSection(context.db, args, context.config.defaultCampaign);
        return ok(`Saved world section "${section.title}".`, section);
      }),
  );
}
