import { referenceSchema, relationshipSetInputSchema } from "@roleplay/contracts";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { listRelationships, setRelationship } from "@roleplay/core";
import { z } from "zod";
import type { ToolContext } from "../context.js";
import { guarded, ok } from "./helpers.js";

export function registerRelationshipTools(server: McpServer, context: ToolContext): void {
  server.registerTool(
    "relationship_set",
    {
      title: "Set relationship",
      description:
        "Create or update a directed relationship between two characters: kind, affinity (-100..100), trust (0..100) and notes.",
      inputSchema: relationshipSetInputSchema,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    (args) =>
      guarded(context.logger, "relationship_set", async () => {
        const relationship = await setRelationship(
          context.db,
          args,
          context.config.defaultCampaign,
        );
        return ok(
          `Relationship ${relationship.fromName} → ${relationship.toName}: ${relationship.kind}.`,
          relationship,
        );
      }),
  );

  server.registerTool(
    "relationship_list",
    {
      title: "List relationships",
      description: "List relationship edges, optionally for one character and direction.",
      inputSchema: z.object({
        campaign: referenceSchema.optional(),
        character: referenceSchema.optional(),
        direction: z.enum(["from", "to", "both"]).optional(),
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
      guarded(context.logger, "relationship_list", async () => {
        const page = await listRelationships(
          context.db,
          {
            ...(args.campaign ? { campaign: args.campaign } : {}),
            ...(args.character ? { character: args.character } : {}),
            ...(args.direction ? { direction: args.direction } : {}),
            ...(args.limit !== undefined ? { limit: args.limit } : {}),
            ...(args.cursor ? { cursor: args.cursor } : {}),
          },
          context.config.defaultCampaign,
        );
        return ok(
          `${page.items.length} relationship(s)${page.nextCursor ? ", more available" : ""}.`,
          {
            relationships: page.items,
            nextCursor: page.nextCursor,
          },
        );
      }),
  );
}
