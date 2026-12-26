import { HTTPException } from "hono/http-exception";
import type { Context } from "hono";
import { streamSSE } from "hono/streaming";
import type { ZodType } from "zod";
import {
  chatFormCancelSchema,
  chatFormReplySchema,
  chatMessageInputSchema,
  chatPermissionReplySchema,
  chatSessionLinkInputSchema,
  chatSessionListQuerySchema,
  referenceSchema,
} from "@roleplay/contracts";
import { resolveCampaign, type Logger, type ResolvedCampaign } from "@roleplay/core";
import { ChatUnavailableError } from "../chat/errors.js";
import { apiError, validationMessage } from "../http/errors.js";
import type { App, ChatApi, WebAppOptions } from "../types.js";

async function parseJson<T>(c: Context, schema: ZodType<T>): Promise<T> {
  let raw: unknown;
  try {
    raw = await c.req.json();
  } catch {
    throw new HTTPException(400, { message: "A JSON body is required." });
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    throw new HTTPException(400, { message: validationMessage(parsed.error) });
  }
  return parsed.data;
}

function chatCampaign(c: Context, options: WebAppOptions): Promise<ResolvedCampaign> {
  const reference = referenceSchema.parse(c.req.param("campaign"));
  return resolveCampaign(options.db, reference, options.config.defaultCampaign);
}

async function chatAction(
  c: Context,
  logger: Logger,
  action: () => Promise<Response>,
): Promise<Response> {
  try {
    return await action();
  } catch (error) {
    if (error instanceof ChatUnavailableError) {
      logger.warn(
        { requestId: c.get("requestId"), reason: "chat_unavailable" },
        "chat unavailable",
      );
      return apiError(c, 503, "SERVICE_UNAVAILABLE", error.message);
    }
    throw error;
  }
}

function registerChatRoutes(app: App, options: WebAppOptions, chat: ChatApi): void {
  const { logger } = options;

  app.get("/api/campaigns/:campaign/chat", (c) =>
    chatAction(c, logger, async () => {
      const campaign = await chatCampaign(c, options);
      const state = await chat.state(campaign);
      return c.json(state, 200);
    }),
  );

  app.get("/api/campaigns/:campaign/chat/sessions", (c) =>
    chatAction(c, logger, async () => {
      await chatCampaign(c, options);
      const query = chatSessionListQuerySchema.parse(c.req.query());
      const page = await chat.listSessions(query);
      return c.json(page, 200);
    }),
  );

  app.post("/api/campaigns/:campaign/chat/session", (c) =>
    chatAction(c, logger, async () => {
      const campaign = await chatCampaign(c, options);
      const input = await parseJson(c, chatSessionLinkInputSchema);
      const state = await chat.linkSession(campaign, input);
      return c.json(state, 200);
    }),
  );

  app.post("/api/campaigns/:campaign/chat/messages", (c) =>
    chatAction(c, logger, async () => {
      const campaign = await chatCampaign(c, options);
      const input = await parseJson(c, chatMessageInputSchema);
      const result = await chat.send(campaign, input);
      return c.json(result, 200);
    }),
  );

  app.post("/api/campaigns/:campaign/chat/interrupt", (c) =>
    chatAction(c, logger, async () => {
      const campaign = await chatCampaign(c, options);
      const result = await chat.interrupt(campaign);
      return c.json(result, 200);
    }),
  );

  app.post("/api/campaigns/:campaign/chat/permissions/:permissionId", (c) =>
    chatAction(c, logger, async () => {
      const campaign = await chatCampaign(c, options);
      const permissionId = referenceSchema.parse(c.req.param("permissionId"));
      const input = await parseJson(c, chatPermissionReplySchema);
      const result = await chat.replyPermission(campaign, permissionId, input);
      return c.json(result, 200);
    }),
  );

  app.post("/api/campaigns/:campaign/chat/forms/:formId", (c) =>
    chatAction(c, logger, async () => {
      const campaign = await chatCampaign(c, options);
      const formId = referenceSchema.parse(c.req.param("formId"));
      const input = await parseJson(c, chatFormReplySchema);
      const result = await chat.replyForm(campaign, formId, input);
      return c.json(result, 200);
    }),
  );

  app.post("/api/campaigns/:campaign/chat/forms/:formId/cancel", (c) =>
    chatAction(c, logger, async () => {
      const campaign = await chatCampaign(c, options);
      const formId = referenceSchema.parse(c.req.param("formId"));
      const input = await parseJson(c, chatFormCancelSchema);
      const result = await chat.cancelForm(campaign, formId, input);
      return c.json(result, 200);
    }),
  );

  app.get("/api/campaigns/:campaign/chat/events", (c) =>
    chatAction(c, logger, async () => {
      const campaign = await chatCampaign(c, options);
      await chat.ensureLinked(campaign);
      return streamSSE(c, async (stream) => {
        const controller = new AbortController();
        stream.onAbort(() => controller.abort());
        try {
          for await (const event of chat.events(campaign, controller.signal)) {
            await stream.writeSSE({ data: JSON.stringify(event) });
          }
        } catch (error) {
          if (error instanceof ChatUnavailableError) {
            logger.warn({ requestId: c.get("requestId") }, "chat stream unavailable");
          } else {
            logger.warn({ requestId: c.get("requestId") }, "chat stream failed");
          }
        }
      });
    }),
  );
}

export function registerChatRoute(app: App, options: WebAppOptions): void {
  if (options.chat) registerChatRoutes(app, options, options.chat);
}
