import { z } from "zod";
import {
  campaignDetailSchema,
  campaignOverviewSchema,
  campaignShellSchema,
  campaignSummarySchema,
  characterDetailSchema,
  characterPageSchema,
  chatFormCancelSchema,
  chatInterruptResultSchema,
  chatMessageInputSchema,
  chatOkSchema,
  chatPermissionReplySchema,
  chatSendResultSchema,
  chatSessionLinkInputSchema,
  chatSessionPageSchema,
  chatStateSchema,
  type ChatFormReplyInput,
  type ChatSessionLinkInput,
  eventPageSchema,
  eventSchema,
  factionDetailSchema,
  factionPageSchema,
  imageInfoSchema,
  itemPageSchema,
  skillPageSchema,
  worldSectionSchema,
  type Theme,
} from "@roleplay/contracts";

export type {
  ChatEvent,
  ChatForm,
  ChatFormField,
  ChatMessage,
  ChatPermission,
  ChatSendResult,
  ChatSession,
  ChatSessionCandidate,
  ChatSessionPage,
  ChatSessionLinkInput,
  ChatState,
  ChatTool,
} from "@roleplay/contracts";
import { backendUrl, getDesktopConfig } from "./backend.js";

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly candidates?: { id: string; name: string }[];

  constructor(
    status: number,
    code: string,
    message: string,
    candidates?: { id: string; name: string }[],
  ) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    if (candidates) this.candidates = candidates;
  }
}

const sessionSchema = z.object({
  tokenRequired: z.boolean(),
  authenticated: z.boolean(),
});
const okSchema = z.object({ ok: z.literal(true) });
const campaignsResponseSchema = z.object({
  campaigns: z.array(campaignSummarySchema),
  truncated: z.array(z.string()).optional(),
});
const characterResponseSchema = z.object({ character: characterDetailSchema });
const factionResponseSchema = z.object({
  faction: factionDetailSchema,
  events: z.array(eventSchema),
});
const worldResponseSchema = z.object({
  sections: z.array(worldSectionSchema),
  truncated: z.array(z.string()).optional(),
});
const campaignResponseSchema = z.object({ campaign: campaignDetailSchema });
const imageUploadResponseSchema = z.object({ image: imageInfoSchema });
const DESKTOP_BOOT_TIMEOUT_MS = 60_000;
const DESKTOP_BOOT_RETRY_MS = 150;

async function request<T>(
  path: string,
  init: RequestInit | undefined,
  schema: z.ZodType<T>,
  timeoutMs = 15_000,
): Promise<T> {
  const desktop = getDesktopConfig() !== undefined;
  const response = await fetch(backendUrl(path), {
    ...init,
    signal: init?.signal ?? AbortSignal.timeout(timeoutMs),
    credentials: desktop ? "omit" : "same-origin",
    headers: {
      ...(init?.body instanceof FormData ? {} : { "content-type": "application/json" }),
      ...init?.headers,
    },
  });
  if (!response.ok) {
    if (response.status === 401 && path !== "/api/session" && typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent("roleplay:unauthorized"));
    }
    let body: {
      error?: { code?: string; message?: string; candidates?: { id: string; name: string }[] };
    } = {};
    try {
      body = (await response.json()) as typeof body;
    } catch {
      // Keep the generic error.
    }
    throw new ApiError(
      response.status,
      body.error?.code ?? "HTTP_ERROR",
      body.error?.message ?? `Request failed with HTTP ${response.status}.`,
      body.error?.candidates,
    );
  }
  const payload: unknown = await response.json();
  try {
    return schema.parse(payload);
  } catch {
    throw new ApiError(
      response.status,
      "INVALID_RESPONSE",
      "The server returned an unexpected response.",
    );
  }
}

export async function getSession(): Promise<z.output<typeof sessionSchema>> {
  if (!getDesktopConfig()) return request("/api/session", undefined, sessionSchema);
  const deadline = Date.now() + DESKTOP_BOOT_TIMEOUT_MS;
  for (;;) {
    try {
      return await request("/api/session", undefined, sessionSchema, 2_000);
    } catch (error) {
      if (error instanceof ApiError || Date.now() >= deadline) throw error;
      await new Promise((resolve) => setTimeout(resolve, DESKTOP_BOOT_RETRY_MS));
    }
  }
}

export async function createSession(token: string): Promise<void> {
  await request(
    "/api/session",
    {
      method: "POST",
      body: JSON.stringify({ token }),
    },
    okSchema,
  );
}

export async function clearSession(): Promise<void> {
  await request("/api/session", { method: "DELETE" }, okSchema);
}

export function listCampaigns(): Promise<z.output<typeof campaignsResponseSchema>> {
  return request("/api/campaigns", undefined, campaignsResponseSchema);
}

export function getCampaignOverview(
  campaign: string,
): Promise<z.output<typeof campaignOverviewSchema>> {
  return request(
    `/api/campaigns/${encodeURIComponent(campaign)}`,
    undefined,
    campaignOverviewSchema,
  );
}

export function getCampaignMeta(campaign: string): Promise<z.output<typeof campaignShellSchema>> {
  return request(
    `/api/campaigns/${encodeURIComponent(campaign)}/meta`,
    undefined,
    campaignShellSchema,
  );
}

function buildQuery(params: Record<string, string | number | boolean | undefined>): string {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== "") query.set(key, String(value));
  }
  return query.size > 0 ? `?${query.toString()}` : "";
}

export function listCharacters(
  campaign: string,
  params: { role?: string; status?: string; q?: string; limit?: number; cursor?: string } = {},
): Promise<z.output<typeof characterPageSchema>> {
  return request(
    `/api/campaigns/${encodeURIComponent(campaign)}/characters${buildQuery(params)}`,
    undefined,
    characterPageSchema,
  );
}

export function getCharacter(
  campaign: string,
  character: string,
): Promise<z.output<typeof characterResponseSchema>> {
  return request(
    `/api/campaigns/${encodeURIComponent(campaign)}/characters/${encodeURIComponent(character)}`,
    undefined,
    characterResponseSchema,
  );
}

export function listItems(
  campaign: string,
  params: { q?: string; type?: string; rarity?: string; limit?: number; cursor?: string } = {},
): Promise<z.output<typeof itemPageSchema>> {
  return request(
    `/api/campaigns/${encodeURIComponent(campaign)}/items${buildQuery(params)}`,
    undefined,
    itemPageSchema,
  );
}

export function listSkills(
  campaign: string,
  params: { limit?: number; cursor?: string } = {},
): Promise<z.output<typeof skillPageSchema>> {
  return request(
    `/api/campaigns/${encodeURIComponent(campaign)}/skills${buildQuery(params)}`,
    undefined,
    skillPageSchema,
  );
}

export function listFactions(
  campaign: string,
  params: { q?: string; status?: string; limit?: number; cursor?: string } = {},
): Promise<z.output<typeof factionPageSchema>> {
  return request(
    `/api/campaigns/${encodeURIComponent(campaign)}/factions${buildQuery(params)}`,
    undefined,
    factionPageSchema,
  );
}

export function getFaction(
  campaign: string,
  faction: string,
): Promise<z.output<typeof factionResponseSchema>> {
  return request(
    `/api/campaigns/${encodeURIComponent(campaign)}/factions/${encodeURIComponent(faction)}`,
    undefined,
    factionResponseSchema,
  );
}

export function listEvents(
  campaign: string,
  params: {
    character?: string;
    faction?: string;
    kind?: string;
    q?: string;
    includeTurns?: boolean;
    limit?: number;
    cursor?: string;
  } = {},
): Promise<z.output<typeof eventPageSchema>> {
  return request(
    `/api/campaigns/${encodeURIComponent(campaign)}/events${buildQuery(params)}`,
    undefined,
    eventPageSchema,
  );
}

export function getWorld(campaign: string): Promise<z.output<typeof worldResponseSchema>> {
  return request(
    `/api/campaigns/${encodeURIComponent(campaign)}/world`,
    undefined,
    worldResponseSchema,
  );
}

export function updateTheme(
  campaign: string,
  theme: Partial<Theme>,
): Promise<z.output<typeof campaignResponseSchema>> {
  return request(
    `/api/campaigns/${encodeURIComponent(campaign)}/theme`,
    {
      method: "PATCH",
      body: JSON.stringify({ theme }),
    },
    campaignResponseSchema,
  );
}

export function updateSettings(
  campaign: string,
  settings: {
    autoImagesEnabled?: boolean;
    allowAnyImageHost?: boolean;
    imageAllowedHosts?: string[];
  },
): Promise<z.output<typeof campaignResponseSchema>> {
  return request(
    `/api/campaigns/${encodeURIComponent(campaign)}/settings`,
    {
      method: "PATCH",
      body: JSON.stringify(settings),
    },
    campaignResponseSchema,
  );
}

export function uploadImage(input: {
  campaign: string;
  entityType: "character" | "faction" | "item" | "skill";
  entity: string;
  file: File;
}): Promise<z.output<typeof imageUploadResponseSchema>> {
  const body = new FormData();
  body.set("campaign", input.campaign);
  body.set("entityType", input.entityType);
  body.set("entity", input.entity);
  body.set("file", input.file);
  return request("/api/images", { method: "POST", body }, imageUploadResponseSchema, 120_000);
}

export function removeImage(input: {
  campaign: string;
  entityType: "character" | "faction" | "item" | "skill";
  entity: string;
}): Promise<{ ok: true }> {
  return request(
    `/api/campaigns/${encodeURIComponent(input.campaign)}/images/${input.entityType}/${encodeURIComponent(input.entity)}`,
    { method: "DELETE" },
    okSchema,
  );
}

export type ChatPermissionDecision = z.input<typeof chatPermissionReplySchema>["decision"];
export type ChatFormAnswer = ChatFormReplyInput["answer"];

export function getChatState(campaign: string): Promise<z.output<typeof chatStateSchema>> {
  return request(`/api/campaigns/${encodeURIComponent(campaign)}/chat`, undefined, chatStateSchema);
}

export function listChatSessions(
  campaign: string,
  params: { q?: string; limit?: number; cursor?: string } = {},
): Promise<z.output<typeof chatSessionPageSchema>> {
  return request(
    `/api/campaigns/${encodeURIComponent(campaign)}/chat/sessions${buildQuery(params)}`,
    undefined,
    chatSessionPageSchema,
  );
}

export function linkChatSession(
  campaign: string,
  input: ChatSessionLinkInput,
): Promise<z.output<typeof chatStateSchema>> {
  return request(
    `/api/campaigns/${encodeURIComponent(campaign)}/chat/session`,
    {
      method: "POST",
      body: JSON.stringify(chatSessionLinkInputSchema.parse(input)),
    },
    chatStateSchema,
  );
}

export function sendChatMessage(
  campaign: string,
  text: string,
): Promise<z.output<typeof chatSendResultSchema>> {
  return request(
    `/api/campaigns/${encodeURIComponent(campaign)}/chat/messages`,
    {
      method: "POST",
      body: JSON.stringify(chatMessageInputSchema.parse({ text })),
    },
    chatSendResultSchema,
  );
}

export function interruptChat(
  campaign: string,
): Promise<z.output<typeof chatInterruptResultSchema>> {
  return request(
    `/api/campaigns/${encodeURIComponent(campaign)}/chat/interrupt`,
    { method: "POST" },
    chatInterruptResultSchema,
  );
}

export function replyChatPermission(
  campaign: string,
  permissionId: string,
  decision: ChatPermissionDecision,
): Promise<z.output<typeof chatOkSchema>> {
  return request(
    `/api/campaigns/${encodeURIComponent(campaign)}/chat/permissions/${encodeURIComponent(permissionId)}`,
    {
      method: "POST",
      body: JSON.stringify(chatPermissionReplySchema.parse({ decision })),
    },
    chatOkSchema,
  );
}

export function replyChatForm(
  campaign: string,
  formId: string,
  answer: ChatFormAnswer,
): Promise<z.output<typeof chatOkSchema>> {
  return request(
    `/api/campaigns/${encodeURIComponent(campaign)}/chat/forms/${encodeURIComponent(formId)}`,
    {
      method: "POST",
      body: JSON.stringify({ answer }),
    },
    chatOkSchema,
  );
}

export function cancelChatForm(
  campaign: string,
  formId: string,
  message?: string,
): Promise<z.output<typeof chatOkSchema>> {
  return request(
    `/api/campaigns/${encodeURIComponent(campaign)}/chat/forms/${encodeURIComponent(formId)}/cancel`,
    {
      method: "POST",
      body: JSON.stringify(chatFormCancelSchema.parse(message === undefined ? {} : { message })),
    },
    chatOkSchema,
  );
}
