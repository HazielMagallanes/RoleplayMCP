import {
  statDefinitionInputSchema,
  statsAdjustInputSchema,
  statsSetInputSchema,
  referenceSchema,
} from "@roleplay/contracts";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { adjustCharacterStats, defineStats, setCharacterStats } from "@roleplay/core";
import { z } from "zod";
import type { ToolContext } from "../context.js";
import { guarded, ok } from "./helpers.js";

export function registerStatTools(server: McpServer, context: ToolContext): void {
  server.registerTool(
    "stats_define",
    {
      title: "Define stats",
      description:
        "Define or update the campaign's freeform stat system. Each stat has a key, name, range, default and category. Stat bounds accept safe integers or decimal strings and outputs use decimal strings. Use this during campaign setup or when the rules change.",
      inputSchema: z.object({
        campaign: referenceSchema.optional(),
        definitions: z.array(statDefinitionInputSchema).min(1).max(50),
      }),
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    (args) =>
      guarded(context.logger, "stats_define", async () => {
        const definitions = await defineStats(
          context.db,
          args.definitions.map((definition) => ({
            ...definition,
            ...(args.campaign ? { campaign: args.campaign } : {}),
          })),
          context.config.defaultCampaign,
        );
        return ok(`${definitions.length} stat definition(s) saved.`, { definitions });
      }),
  );

  server.registerTool(
    "stats_set",
    {
      title: "Set stats",
      description:
        "Set absolute stat values (and optional max values) for a character. Values accept safe integers or decimal strings for signed 64-bit stats. Use stats_adjust for damage/healing deltas.",
      inputSchema: statsSetInputSchema,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    (args) =>
      guarded(context.logger, "stats_set", async () => {
        const stats = await setCharacterStats(context.db, args, context.config.defaultCampaign);
        return ok(`Updated stats for "${args.character}".`, { stats });
      }),
  );

  server.registerTool(
    "stats_adjust",
    {
      title: "Adjust stats",
      description:
        "Apply deltas to character stats, clamped to the configured range. Deltas accept safe integers or decimal strings for signed 64-bit stats. Use for damage, healing, resource spending and similar changes.",
      inputSchema: statsAdjustInputSchema,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    (args) =>
      guarded(context.logger, "stats_adjust", async () => {
        const stats = await adjustCharacterStats(context.db, args, context.config.defaultCampaign);
        return ok(`Adjusted stats for "${args.character}".`, { stats });
      }),
  );
}
