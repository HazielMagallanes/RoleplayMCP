import {
  MAX_SEARCH_QUERY_LENGTH,
  eventRecordInputSchema,
  eventUpdateInputSchema,
  referenceSchema,
} from "@roleplay/contracts";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { listEvents, recordEvent, updateEvent } from "@roleplay/core";
import { z } from "zod";
import type { ToolContext } from "../context.js";
import { guarded, ok } from "./helpers.js";

export function registerEventTools(server: McpServer, context: ToolContext): void {
  server.registerTool(
    "event_record",
    {
      title: "Record event",
      description:
        "Record a curated scene, milestone or session event with participants, factions, location and in-world date. Use turn_commit for ordinary turns; use this for meaningful story beats.",
      inputSchema: eventRecordInputSchema,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    (args) =>
      guarded(context.logger, "event_record", async () => {
        const event = await recordEvent(context.db, args, context.config.defaultCampaign);
        return ok(`Recorded ${event.kind} event "${event.title}".`, event);
      }),
  );

  server.registerTool(
    "event_list",
    {
      title: "List events",
      description:
        "Read the campaign timeline. Turns are hidden by default; set includeTurns to show them. Filter by character, faction, kind or text.",
      inputSchema: z.object({
        campaign: referenceSchema.optional(),
        character: referenceSchema.optional().describe("Only events involving this character"),
        faction: referenceSchema.optional().describe("Only events involving this faction"),
        kind: z.enum(["turn", "scene", "milestone", "session"]).optional(),
        q: z.string().max(MAX_SEARCH_QUERY_LENGTH).optional(),
        includeTurns: z.boolean().optional(),
        limit: z.number().int().min(1).max(200).optional(),
        cursor: z.string().max(512).optional(),
      }),
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    (args) =>
      guarded(context.logger, "event_list", async () => {
        const page = await listEvents(
          context.db,
          {
            ...(args.campaign ? { campaign: args.campaign } : {}),
            ...(args.character ? { character: args.character } : {}),
            ...(args.faction ? { faction: args.faction } : {}),
            ...(args.kind ? { kind: args.kind } : {}),
            ...(args.q ? { q: args.q } : {}),
            ...(args.includeTurns !== undefined ? { includeTurns: args.includeTurns } : {}),
            ...(args.limit !== undefined ? { limit: args.limit } : {}),
            ...(args.cursor ? { cursor: args.cursor } : {}),
          },
          context.config.defaultCampaign,
        );
        return ok(
          `${page.items.length} event(s)${page.nextCursor ? ", more available" : ""}.`,
          page,
        );
      }),
  );

  server.registerTool(
    "event_update",
    {
      title: "Update event",
      description:
        "Correct an event's title, summary, details, date, location, importance or tags.",
      inputSchema: eventUpdateInputSchema,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    (args) =>
      guarded(context.logger, "event_update", async () => {
        const event = await updateEvent(context.db, args, context.config.defaultCampaign);
        return ok(`Updated event "${event.title}".`, event);
      }),
  );
}
