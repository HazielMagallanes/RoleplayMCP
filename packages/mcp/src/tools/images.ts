import { imageAttachInputSchema, imageRemoveInputSchema } from "@roleplay/contracts";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { attachImage, removeEntityImage } from "@roleplay/core";
import type { ToolContext } from "../context.js";
import { guarded, ok } from "./helpers.js";

export function registerImageTools(server: McpServer, context: ToolContext): void {
  server.registerTool(
    "image_attach",
    {
      title: "Attach image",
      description:
        "Attach artwork to an NPC, faction, item or skill from a direct image URL, a source page (Open Graph fallback) or a file inside ROLEPLAY_IMPORT_DIR. Include source and credit. Remote hosts must match the campaign's imageAllowedHosts or ROLEPLAY_IMAGE_ALLOWED_HOSTS unless the campaign has allowAnyImageHost enabled; empty lists deny remote fetches by default. Private, loopback and link-local addresses are always rejected. Player characters are rejected: only the user can upload their portraits.",
      inputSchema: imageAttachInputSchema,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: true,
      },
    },
    (args) =>
      guarded(context.logger, "image_attach", async () => {
        const image = await attachImage(
          context.db,
          {
            mediaStore: context.mediaStore,
            importDir: context.config.importDir,
            imageAllowedHosts: context.config.imageAllowedHosts,
          },
          args,
          context.config.defaultCampaign,
        );
        return ok(`Attached ${image.kind} image (${image.width}×${image.height}).`, { image });
      }),
  );

  server.registerTool(
    "image_remove",
    {
      title: "Remove image",
      description:
        "Remove a non-player-character image. PCs can only have their portraits removed through the web UI.",
      inputSchema: imageRemoveInputSchema,
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    (args) =>
      guarded(context.logger, "image_remove", async () => {
        await removeEntityImage(
          context.db,
          {
            mediaStore: context.mediaStore,
            importDir: context.config.importDir,
            imageAllowedHosts: context.config.imageAllowedHosts,
          },
          args,
          context.config.defaultCampaign,
        );
        return ok(`Removed image from ${args.entityType} "${args.entity}".`, { ok: true });
      }),
  );
}
