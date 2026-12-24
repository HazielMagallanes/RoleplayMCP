import { turnCommitInputSchema } from "@roleplay/contracts";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { RequestHandlerExtra } from "@modelcontextprotocol/sdk/shared/protocol.js";
import type { ServerNotification, ServerRequest } from "@modelcontextprotocol/sdk/types.js";
import { commitTurn } from "@roleplay/core";
import { createHash } from "node:crypto";
import type { ToolContext } from "../context.js";
import { guarded, ok } from "./helpers.js";

function sessionRef(
  extra: RequestHandlerExtra<ServerRequest, ServerNotification>,
): string | undefined {
  const meta = extra._meta;
  const raw = meta?.["ai.opencode/sessionID"] ?? extra.sessionId;
  if (typeof raw !== "string" || raw.length === 0) return undefined;
  return createHash("sha256").update(raw).digest("hex").slice(0, 32);
}

export function registerTurnTools(server: McpServer, context: ToolContext): void {
  server.registerTool(
    "turn_commit",
    {
      title: "Commit turn",
      description:
        "The standard save point during play. Atomically records a turn and applies all state changes: stats, inventory, skills, relationships, faction reputation/influence, character status, world sections and in-world time. Call once before ending any turn where state changed; do not duplicate a delta already applied by another tool. OOC/no-change turns do not need a commit. Retries with the same clientTurnId are idempotent; payload-only retries dedupe for five minutes.",
      inputSchema: turnCommitInputSchema,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    (args, extra) =>
      guarded(context.logger, "turn_commit", async () => {
        const ref = sessionRef(extra);
        const result = await commitTurn(context.db, args, context.config.defaultCampaign, {
          ...(ref ? { sessionRef: ref } : {}),
        });
        return ok(
          result.deduplicated
            ? "This exact turn was already committed; no changes were applied again."
            : `Committed turn (${result.applied} change${result.applied === 1 ? "" : "s"}).`,
          result,
        );
      }),
  );
}
