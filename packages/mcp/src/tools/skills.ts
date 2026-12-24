import {
  skillAdjustInputSchema,
  skillAssignInputSchema,
  skillCreateInputSchema,
  skillUpdateInputSchema,
  referenceSchema,
} from "@roleplay/contracts";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { adjustSkill, assignSkill, createSkill, listSkillPage, updateSkill } from "@roleplay/core";
import { z } from "zod";
import type { ToolContext } from "../context.js";
import { guarded, ok } from "./helpers.js";

export function registerSkillTools(server: McpServer, context: ToolContext): void {
  server.registerTool(
    "skill_create",
    {
      title: "Create skill",
      description:
        "Create a campaign skill with an emoji icon, category and description. New skills without art should get an image via image search + image_attach.",
      inputSchema: skillCreateInputSchema,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    (args) =>
      guarded(context.logger, "skill_create", async () => {
        const skill = await createSkill(context.db, args, context.config.defaultCampaign);
        return ok(`Created skill "${skill.name}". Image is missing: search and attach one.`, {
          skill,
          imageAction: {
            status: "missing",
            suggestedQuery: `${skill.name}, ${skill.category ?? ""} skill icon, game art, no text`,
            attachWith: "image_attach",
          },
        });
      }),
  );

  server.registerTool(
    "skill_update",
    {
      title: "Update skill",
      description: "Update a skill's name, description, category or icon.",
      inputSchema: skillUpdateInputSchema,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    (args) =>
      guarded(context.logger, "skill_update", async () => {
        const skill = await updateSkill(context.db, args, context.config.defaultCampaign);
        return ok(`Updated skill "${skill.name}".`, skill);
      }),
  );

  server.registerTool(
    "skill_list",
    {
      title: "List skills",
      description: "List campaign skills with their holders and mastery values.",
      inputSchema: z.object({
        campaign: referenceSchema.optional(),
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
      guarded(context.logger, "skill_list", async () => {
        const page = await listSkillPage(
          context.db,
          args.campaign,
          context.config.defaultCampaign,
          args.limit ?? 50,
          args.cursor,
        );
        return ok(`${page.items.length} skill(s)${page.nextCursor ? ", more available" : ""}.`, {
          skills: page.items,
          nextCursor: page.nextCursor,
        });
      }),
  );

  server.registerTool(
    "skill_assign",
    {
      title: "Assign skill",
      description:
        "Assign a skill to a character or set its mastery (0-100) absolutely. Rank is derived when omitted. Use skill_adjust for deltas.",
      inputSchema: skillAssignInputSchema,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    (args) =>
      guarded(context.logger, "skill_assign", async () => {
        const skill = await assignSkill(context.db, args, context.config.defaultCampaign);
        return ok(
          `${args.character} → ${skill.name}: ${skill.mastery}/100 (${skill.rank}).`,
          skill,
        );
      }),
  );

  server.registerTool(
    "skill_adjust",
    {
      title: "Adjust skill mastery",
      description:
        "Increase or decrease a character's skill mastery by a delta (-100..100), clamped to 0..100. Not idempotent; do not retry blindly.",
      inputSchema: skillAdjustInputSchema,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    (args) =>
      guarded(context.logger, "skill_adjust", async () => {
        const skill = await adjustSkill(context.db, args, context.config.defaultCampaign);
        return ok(
          `${args.character} → ${skill.name}: ${skill.mastery}/100 (${skill.rank}).`,
          skill,
        );
      }),
  );
}
