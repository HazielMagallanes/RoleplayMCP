import { z } from "zod";
import { referenceSchema } from "./common.js";

export const CHAT_MESSAGE_MAX_LENGTH = 50_000;
export const CHAT_SESSION_PAGE_DEFAULT_LIMIT = 20;
export const CHAT_SESSION_PAGE_MAX_LIMIT = 50;

const chatFormAnswerValueSchema = z.union([
  z.string().max(10_000),
  z.number().finite(),
  z.boolean(),
  z.array(z.string().max(10_000)).max(50),
]);

export const chatMessageInputSchema = z.object({
  text: z.string().trim().min(1).max(CHAT_MESSAGE_MAX_LENGTH),
});

export const chatPermissionReplySchema = z.object({
  decision: z.enum(["once", "always", "reject"]),
});

export const chatFormReplySchema = z.object({
  answer: z.record(z.string().trim().min(1).max(200), chatFormAnswerValueSchema),
});

export const chatFormCancelSchema = z.object({
  message: z.string().trim().max(2_000).optional(),
});

export const chatToolStatusSchema = z.enum(["running", "completed", "failed"]);

export const chatToolSchema = z.object({
  id: z.string(),
  name: z.string(),
  status: chatToolStatusSchema,
});

export const chatMessageSchema = z.object({
  id: z.string(),
  role: z.enum(["user", "assistant"]),
  text: z.string(),
  createdAt: z.number(),
  tools: z.array(chatToolSchema).optional(),
});

export const chatPermissionSchema = z.object({
  id: z.string(),
  action: z.string(),
  resources: z.array(z.string()),
  message: z.string().nullable().optional(),
});

export const chatFormOptionSchema = z.object({
  value: z.string(),
  label: z.string(),
  description: z.string().optional(),
});

export const chatFormFieldSchema = z.object({
  key: z.string(),
  type: z.enum(["string", "number", "integer", "boolean", "multiselect", "external"]),
  title: z.string().optional(),
  description: z.string().optional(),
  required: z.boolean().optional(),
  hidden: z.boolean().optional(),
  options: z.array(chatFormOptionSchema).optional(),
  custom: z.boolean().optional(),
  placeholder: z.string().optional(),
  minLength: z.number().int().optional(),
  maxLength: z.number().int().optional(),
  minimum: z.number().optional(),
  maximum: z.number().optional(),
  default: z.union([z.string(), z.number(), z.boolean(), z.array(z.string())]).optional(),
  url: z.string().optional(),
  format: z.enum(["email", "uri", "date", "date-time"]).optional(),
});

export const chatFormSchema = z.object({
  id: z.string(),
  title: z.string(),
  description: z.string().optional(),
  fields: z.array(chatFormFieldSchema).min(1),
});

export const chatModelSchema = z.object({
  providerID: z.string(),
  id: z.string(),
});

export const chatSessionSchema = z.object({
  id: z.string(),
  title: z.string().nullable(),
  agent: z.string().nullable(),
  model: chatModelSchema.nullable(),
});

export const chatStateSchema = z.object({
  session: chatSessionSchema.nullable(),
  messages: z.array(chatMessageSchema),
  permissions: z.array(chatPermissionSchema),
  forms: z.array(chatFormSchema),
  running: z.boolean(),
  truncated: z.array(z.string()).optional(),
});

export const chatSessionCandidateSchema = z.object({
  id: z.string(),
  title: z.string().nullable(),
  agent: z.string().nullable(),
  model: chatModelSchema.nullable(),
  createdAt: z.number(),
  updatedAt: z.number(),
  directory: z.string().nullable(),
  running: z.boolean(),
  linkedCampaign: z
    .object({
      slug: z.string(),
      name: z.string(),
    })
    .nullable(),
});

export const chatSessionPageSchema = z.object({
  sessions: z.array(chatSessionCandidateSchema),
  nextCursor: z.string().nullable(),
});

export const chatSessionListQuerySchema = z.object({
  q: z.string().trim().max(200).optional(),
  limit: z.coerce
    .number()
    .int()
    .min(1)
    .max(CHAT_SESSION_PAGE_MAX_LIMIT)
    .default(CHAT_SESSION_PAGE_DEFAULT_LIMIT),
  cursor: z.string().trim().min(1).max(500).optional(),
});

export const chatSessionLinkInputSchema = z.discriminatedUnion("mode", [
  z.object({
    mode: z.literal("existing"),
    sessionId: referenceSchema,
  }),
  z.object({
    mode: z.literal("new"),
  }),
]);

export const chatSendResultSchema = z.object({
  accepted: z.literal(true),
  messageId: z.string(),
  createdAt: z.number(),
});

export const chatInterruptResultSchema = z.object({
  interrupted: z.boolean(),
});

export const chatOkSchema = z.object({ ok: z.literal(true) });

export const chatEventSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("status"),
    running: z.boolean(),
    outcome: z.enum(["succeeded", "failed", "interrupted"]).optional(),
  }),
  z.object({
    type: z.literal("text"),
    messageId: z.string(),
    delta: z.string(),
  }),
  z.object({
    type: z.literal("tool"),
    id: z.string(),
    name: z.string().optional(),
    status: chatToolStatusSchema,
  }),
  z.object({
    type: z.literal("permission"),
    permission: chatPermissionSchema,
  }),
  z.object({
    type: z.literal("permission_replied"),
    requestId: z.string(),
  }),
  z.object({
    type: z.literal("form"),
    form: chatFormSchema,
  }),
  z.object({
    type: z.literal("form_settled"),
    formId: z.string(),
  }),
]);

export type ChatMessageInput = z.input<typeof chatMessageInputSchema>;
export type ChatPermissionReplyInput = z.input<typeof chatPermissionReplySchema>;
export type ChatFormReplyInput = z.input<typeof chatFormReplySchema>;
export type ChatFormCancelInput = z.input<typeof chatFormCancelSchema>;
export type ChatTool = z.output<typeof chatToolSchema>;
export type ChatMessage = z.output<typeof chatMessageSchema>;
export type ChatPermission = z.output<typeof chatPermissionSchema>;
export type ChatFormField = z.output<typeof chatFormFieldSchema>;
export type ChatForm = z.output<typeof chatFormSchema>;
export type ChatSession = z.output<typeof chatSessionSchema>;
export type ChatState = z.output<typeof chatStateSchema>;
export type ChatSessionCandidate = z.output<typeof chatSessionCandidateSchema>;
export type ChatSessionPage = z.output<typeof chatSessionPageSchema>;
export type ChatSessionListQuery = z.output<typeof chatSessionListQuerySchema>;
export type ChatSessionLinkInput = z.output<typeof chatSessionLinkInputSchema>;
export type ChatSendResult = z.output<typeof chatSendResultSchema>;
export type ChatInterruptResult = z.output<typeof chatInterruptResultSchema>;
export type ChatEvent = z.output<typeof chatEventSchema>;
