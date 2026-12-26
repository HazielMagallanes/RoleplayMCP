import { mkdir } from "node:fs/promises";
import { z } from "zod";
import {
  chatFormCancelSchema,
  chatFormReplySchema,
  chatMessageInputSchema,
  chatPermissionReplySchema,
  chatSessionLinkInputSchema,
  chatSessionListQuerySchema,
  type ChatEvent,
  type ChatForm,
  type ChatMessage,
  type ChatPermission,
  type ChatSession,
  type ChatSessionCandidate,
  type ChatSessionListQuery,
  type ChatState,
  type ChatTool,
} from "@roleplay/contracts";
import {
  badRequest,
  conflict,
  getCampaignChatSession,
  getCampaignChatSessionByOpenCodeSessionId,
  isAppError,
  listCampaignChatSessionLinks,
  notFound,
  saveCampaignChatSession,
  type CampaignChatSessionLink,
  type Database,
  type Logger,
  type ResolvedCampaign,
} from "@roleplay/core";
import { ChatUnavailableError } from "./errors.js";
import {
  OpenCodeClient,
  OpenCodeError,
  type OpenCodeConnection,
  type OpenCodeEvent,
  type OpenCodeForm,
  type OpenCodeMessage,
  type OpenCodePermission,
  type OpenCodeSession,
} from "./opencode-client.js";

export interface CampaignChatServiceOptions {
  db: Database;
  connect: () => Promise<OpenCodeConnection>;
  closeConnection?: () => Promise<void>;
  workspaceDir: string;
  logger: Logger;
  maxMessagePages?: number;
}

const formOptionSchema = z.object({
  value: z.string(),
  label: z.string(),
  description: z.string().optional(),
});

const formFieldSchema = z.object({
  key: z.string(),
  type: z.enum(["string", "number", "integer", "boolean", "multiselect", "external"]),
  title: z.string().optional(),
  description: z.string().optional(),
  required: z.boolean().optional(),
  hidden: z.boolean().optional(),
  options: z.array(formOptionSchema).optional(),
  custom: z.boolean().optional(),
  placeholder: z.string().optional(),
  format: z.enum(["email", "uri", "date", "date-time"]).optional(),
  url: z.string().optional(),
});

const openCodeFormSchema = z.object({
  id: z.string(),
  sessionID: z.string(),
  title: z.string(),
  fields: z.array(formFieldSchema),
});

const messagePartSchema = z.object({
  type: z.string().optional(),
  text: z.string().optional(),
  id: z.string().optional(),
  name: z.string().optional(),
  state: z.object({ status: z.string().optional() }).optional(),
});

const openCodeMessageSchema = z.object({
  id: z.string(),
  type: z.string(),
  text: z.string().optional(),
  time: z.object({ created: z.number().optional() }).optional(),
  content: z.array(messagePartSchema).optional(),
});

const permissionDataSchema = z.object({
  id: z.string(),
  sessionID: z.string(),
  action: z.string(),
  resources: z.array(z.string()),
  message: z.string().nullable().optional(),
});

const formEventSchema = z.object({ form: openCodeFormSchema });

const knownEventSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("session.execution.started"),
    data: z.object({ sessionID: z.string() }),
  }),
  z.object({
    type: z.literal("session.execution.succeeded"),
    data: z.object({ sessionID: z.string() }),
  }),
  z.object({
    type: z.literal("session.execution.failed"),
    data: z.object({ sessionID: z.string() }),
  }),
  z.object({
    type: z.literal("session.execution.interrupted"),
    data: z.object({ sessionID: z.string() }),
  }),
  z.object({
    type: z.literal("session.text.delta"),
    data: z.object({
      sessionID: z.string(),
      assistantMessageID: z.string(),
      delta: z.string(),
    }),
  }),
  z.object({
    type: z.literal("session.tool.input.started"),
    data: z.object({ sessionID: z.string(), id: z.string(), name: z.string() }),
  }),
  z.object({
    type: z.literal("session.tool.success"),
    data: z.object({ sessionID: z.string(), id: z.string() }),
  }),
  z.object({
    type: z.literal("session.tool.failed"),
    data: z.object({ sessionID: z.string(), id: z.string() }),
  }),
  z.object({
    type: z.literal("permission.asked"),
    data: permissionDataSchema,
  }),
  z.object({
    type: z.literal("permission.replied"),
    data: z.object({ sessionID: z.string(), requestID: z.string() }),
  }),
  z.object({
    type: z.literal("form.created"),
    data: formEventSchema,
  }),
  z.object({
    type: z.literal("form.replied"),
    data: z.object({ sessionID: z.string(), id: z.string() }),
  }),
  z.object({
    type: z.literal("form.cancelled"),
    data: z.object({ sessionID: z.string(), id: z.string() }),
  }),
]);

function mapToolStatus(status: string | undefined): ChatTool["status"] {
  if (status === "completed") return "completed";
  if (status === "error") return "failed";
  return "running";
}

export function mapOpenCodeMessages(messages: OpenCodeMessage[]): ChatMessage[] {
  const result: ChatMessage[] = [];
  for (const message of messages) {
    const parsed = openCodeMessageSchema.safeParse(message);
    if (!parsed.success) continue;
    const raw = parsed.data;
    if (raw.type === "user") {
      result.push({
        id: raw.id,
        role: "user",
        text: raw.text ?? "",
        createdAt: raw.time?.created ?? 0,
      });
    } else if (raw.type === "assistant") {
      const content = raw.content ?? [];
      const text = content
        .filter((part) => part.type === "text")
        .map((part) => part.text ?? "")
        .join("");
      const tools = content
        .filter((part) => part.type === "tool")
        .map((part) => ({
          id: part.id ?? "",
          name: part.name ?? "Tool",
          status: mapToolStatus(part.state?.status),
        }));
      if (text || tools.length > 0) {
        result.push({
          id: raw.id,
          role: "assistant",
          text,
          createdAt: raw.time?.created ?? 0,
          ...(tools.length > 0 ? { tools } : {}),
        });
      }
    }
  }
  return result;
}

function mapOpenCodeForm(form: OpenCodeForm): ChatForm {
  return {
    id: form.id,
    title: form.title,
    fields: form.fields,
  };
}

function mapOpenCodePermission(permission: OpenCodePermission): ChatPermission {
  return {
    id: permission.id,
    action: permission.action,
    resources: permission.resources,
    message: permission.message ?? null,
  };
}

function mapOpenCodeSession(session: OpenCodeSession): ChatSession {
  return {
    id: session.id,
    title: session.title ?? null,
    agent: session.agent ?? null,
    model: session.model ? { providerID: session.model.providerID, id: session.model.id } : null,
  };
}

function mapSessionCandidate(
  session: OpenCodeSession,
  running: boolean,
  link: CampaignChatSessionLink | undefined,
): ChatSessionCandidate {
  const createdAt = session.time?.created ?? 0;
  return {
    id: session.id,
    title: session.title ?? null,
    agent: session.agent ?? null,
    model: session.model ? { providerID: session.model.providerID, id: session.model.id } : null,
    createdAt,
    updatedAt: session.time?.updated ?? createdAt,
    directory: session.location?.directory ?? null,
    running,
    linkedCampaign: link ? { slug: link.campaignSlug, name: link.campaignName } : null,
  };
}

function emptyChatState(): ChatState {
  return { session: null, messages: [], permissions: [], forms: [], running: false };
}

export function campaignBindingText(campaign: ResolvedCampaign): string {
  return [
    "This chat is permanently scoped to a single RoleplayMCP campaign.",
    `Campaign: ${campaign.name}`,
    `Slug: ${campaign.slug}`,
    `ID: ${campaign.id}`,
    "Always use this campaign for campaign_context and every RoleplayMCP tool; never ask which campaign to play.",
  ].join("\n");
}

export function mapOpenCodeEvent(event: OpenCodeEvent, sessionId: string): ChatEvent | null {
  const parsed = knownEventSchema.safeParse(event);
  if (!parsed.success) return null;
  const known = parsed.data;
  if (known.type === "form.created") {
    if (known.data.form.sessionID !== sessionId) return null;
    return { type: "form", form: mapOpenCodeForm(known.data.form) };
  }
  if (known.data.sessionID !== sessionId) return null;
  switch (known.type) {
    case "session.execution.started":
      return { type: "status", running: true };
    case "session.execution.succeeded":
      return { type: "status", running: false, outcome: "succeeded" };
    case "session.execution.failed":
      return { type: "status", running: false, outcome: "failed" };
    case "session.execution.interrupted":
      return { type: "status", running: false, outcome: "interrupted" };
    case "session.text.delta":
      return {
        type: "text",
        messageId: known.data.assistantMessageID,
        delta: known.data.delta,
      };
    case "session.tool.input.started":
      return { type: "tool", id: known.data.id, name: known.data.name, status: "running" };
    case "session.tool.success":
      return { type: "tool", id: known.data.id, status: "completed" };
    case "session.tool.failed":
      return { type: "tool", id: known.data.id, status: "failed" };
    case "permission.asked":
      return { type: "permission", permission: mapOpenCodePermission(known.data) };
    case "permission.replied":
      return { type: "permission_replied", requestId: known.data.requestID };
    case "form.replied":
    case "form.cancelled":
      return { type: "form_settled", formId: known.data.id };
  }
}

function translateChatError(error: unknown): never {
  if (isAppError(error) || error instanceof ChatUnavailableError) throw error;
  if (error instanceof OpenCodeError) {
    if (error.status === 401 || error.status === 403) {
      throw new ChatUnavailableError(
        "OpenCode authentication failed. Check that OpenCode is installed and signed in.",
      );
    }
    throw new ChatUnavailableError("OpenCode chat is unavailable.");
  }
  throw error;
}

export class CampaignChatService {
  private clientPromise: Promise<OpenCodeClient> | undefined;
  private readonly pendingSessions = new Map<string, Promise<OpenCodeSession>>();
  private linkChain: Promise<void> = Promise.resolve();

  constructor(private readonly options: CampaignChatServiceOptions) {}

  private serializedLink<T>(action: () => Promise<T>): Promise<T> {
    const run = this.linkChain.then(action);
    this.linkChain = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  private async run<T>(action: () => Promise<T>): Promise<T> {
    try {
      return await action();
    } catch (error) {
      translateChatError(error);
    }
  }

  private async getClient(): Promise<OpenCodeClient> {
    if (!this.clientPromise) {
      const pending = (async () => {
        await mkdir(this.options.workspaceDir, { recursive: true });
        const connection = await this.options.connect();
        return new OpenCodeClient(connection);
      })();
      this.clientPromise = pending;
      void pending.catch(() => {
        this.clientPromise = undefined;
      });
    }
    return this.clientPromise;
  }

  private async createSession(
    campaign: ResolvedCampaign,
    client: OpenCodeClient,
  ): Promise<OpenCodeSession> {
    const session = await client.createSession({
      title: `Chat: ${campaign.name}`,
      agent: "roleplay",
      location: { directory: this.options.workspaceDir },
      metadata: {
        kind: "roleplayCampaign",
        campaignId: campaign.id,
        campaignSlug: campaign.slug,
      },
    });
    await client.synthetic(session.id, {
      text: campaignBindingText(campaign),
      description: "Campaign scope",
      metadata: { kind: "roleplayCampaignBinding" },
      resume: false,
    });
    await saveCampaignChatSession(this.options.db, campaign.id, session.id);
    return session;
  }

  private async resolveSession(
    campaign: ResolvedCampaign,
    client: OpenCodeClient,
  ): Promise<OpenCodeSession> {
    const mapping = await getCampaignChatSession(this.options.db, campaign.id);
    if (!mapping) {
      throw conflict("Link this campaign to an OpenCode session first.");
    }
    const existing = await client.getSession(mapping.opencodeSessionId);
    if (existing) return existing;
    const pending = this.pendingSessions.get(campaign.id);
    if (pending) return pending;
    const created = this.createSession(campaign, client).finally(() => {
      this.pendingSessions.delete(campaign.id);
    });
    this.pendingSessions.set(campaign.id, created);
    return created;
  }

  private async buildState(client: OpenCodeClient, session: OpenCodeSession): Promise<ChatState> {
    const [messagePage, permissions, forms, active] = await Promise.all([
      client.messages(session.id, this.options.maxMessagePages),
      client.permissions(session.id),
      client.forms(session.id),
      client.activeSessions(),
    ]);
    const state: ChatState = {
      session: mapOpenCodeSession(session),
      messages: mapOpenCodeMessages(messagePage.messages),
      permissions: permissions.map(mapOpenCodePermission),
      forms: forms.map(mapOpenCodeForm),
      running: Object.hasOwn(active, session.id),
    };
    if (messagePage.truncated) state.truncated = ["messages"];
    return state;
  }

  async state(campaign: ResolvedCampaign): Promise<ChatState> {
    return this.run(async () => {
      const mapping = await getCampaignChatSession(this.options.db, campaign.id);
      if (!mapping) return emptyChatState();
      const client = await this.getClient();
      const session = await this.resolveSession(campaign, client);
      return this.buildState(client, session);
    });
  }

  async listSessions(input: unknown = {}): Promise<{
    sessions: ChatSessionCandidate[];
    nextCursor: string | null;
  }> {
    return this.run(async () => {
      const query: ChatSessionListQuery = chatSessionListQuerySchema.parse(input);
      const client = await this.getClient();
      const [page, active, links] = await Promise.all([
        client.listSessions({
          limit: query.limit,
          ...(query.q ? { search: query.q } : {}),
          ...(query.cursor ? { cursor: query.cursor } : {}),
        }),
        client.activeSessions(),
        listCampaignChatSessionLinks(this.options.db),
      ]);
      const linksBySession = new Map(links.map((link) => [link.opencodeSessionId, link] as const));
      return {
        sessions: page.sessions.map((session) =>
          mapSessionCandidate(
            session,
            Object.hasOwn(active, session.id),
            linksBySession.get(session.id),
          ),
        ),
        nextCursor: page.nextCursor,
      };
    });
  }

  async ensureLinked(campaign: ResolvedCampaign): Promise<void> {
    const mapping = await getCampaignChatSession(this.options.db, campaign.id);
    if (!mapping) {
      throw conflict("Link this campaign to an OpenCode session first.");
    }
  }

  async linkSession(campaign: ResolvedCampaign, input: unknown): Promise<ChatState> {
    return this.run(async () => {
      const parsed = chatSessionLinkInputSchema.parse(input);
      return this.serializedLink(async () => {
        const client = await this.getClient();
        const current = await getCampaignChatSession(this.options.db, campaign.id);
        if (parsed.mode === "existing") {
          const target = await client.getSession(parsed.sessionId);
          if (!target) throw notFound("OpenCode session", parsed.sessionId);
          if (target.parentID) {
            throw badRequest("Child OpenCode sessions cannot be linked to a campaign chat.");
          }
          const existingLink = await getCampaignChatSessionByOpenCodeSessionId(
            this.options.db,
            target.id,
          );
          if (existingLink && existingLink.campaignId !== campaign.id) {
            throw conflict("This OpenCode session is already linked to another campaign.");
          }
          if (current && current.opencodeSessionId !== target.id) {
            const active = await client.activeSessions();
            if (Object.hasOwn(active, current.opencodeSessionId)) {
              throw conflict("Stop the current chat before changing its linked session.");
            }
          }
          if (!current || current.opencodeSessionId !== target.id) {
            await saveCampaignChatSession(this.options.db, campaign.id, target.id);
          }
        } else {
          if (current) {
            const active = await client.activeSessions();
            if (Object.hasOwn(active, current.opencodeSessionId)) {
              throw conflict("Stop the current chat before starting a new session.");
            }
          }
          await this.createSession(campaign, client);
        }
        return this.state(campaign);
      });
    });
  }

  async send(campaign: ResolvedCampaign, input: unknown) {
    return this.run(async () => {
      const parsed = chatMessageInputSchema.parse(input);
      const client = await this.getClient();
      const session = await this.resolveSession(campaign, client);
      const active = await client.activeSessions();
      if (Object.hasOwn(active, session.id)) {
        throw conflict("The Roleplay agent is already replying for this campaign.");
      }
      const item = await client.prompt(session.id, parsed.text);
      return { accepted: true as const, messageId: item.id, createdAt: item.time.created };
    });
  }

  async interrupt(campaign: ResolvedCampaign) {
    return this.run(async () => {
      const client = await this.getClient();
      const session = await this.resolveSession(campaign, client);
      const result = await client.interrupt(session.id);
      return { interrupted: result.interrupted };
    });
  }

  async replyPermission(campaign: ResolvedCampaign, requestId: string, input: unknown) {
    return this.run(async () => {
      const parsed = chatPermissionReplySchema.parse(input);
      const client = await this.getClient();
      const session = await this.resolveSession(campaign, client);
      await client.replyPermission(session.id, requestId, parsed.decision);
      return { ok: true as const };
    });
  }

  async replyForm(campaign: ResolvedCampaign, formId: string, input: unknown) {
    return this.run(async () => {
      const parsed = chatFormReplySchema.parse(input);
      const client = await this.getClient();
      const session = await this.resolveSession(campaign, client);
      await client.replyForm(session.id, formId, parsed.answer);
      return { ok: true as const };
    });
  }

  async cancelForm(campaign: ResolvedCampaign, formId: string, input: unknown) {
    return this.run(async () => {
      const parsed = chatFormCancelSchema.parse(input);
      const client = await this.getClient();
      const session = await this.resolveSession(campaign, client);
      await client.cancelForm(session.id, formId, parsed.message);
      return { ok: true as const };
    });
  }

  async *events(campaign: ResolvedCampaign, signal?: AbortSignal): AsyncGenerator<ChatEvent> {
    try {
      const client = await this.getClient();
      const session = await this.resolveSession(campaign, client);
      for await (const event of client.streamEvents(signal)) {
        const mapped = mapOpenCodeEvent(event, session.id);
        if (mapped) yield mapped;
      }
    } catch (error) {
      translateChatError(error);
    }
  }

  async close(): Promise<void> {
    this.clientPromise = undefined;
    if (this.options.closeConnection) await this.options.closeConnection();
  }
}
