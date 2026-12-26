import { chatEventSchema, type ChatEvent } from "@roleplay/contracts";
import { ApiError } from "./api.js";
import { backendUrl, getDesktopConfig } from "./backend.js";

function chatEventUrl(campaign: string): string {
  return backendUrl(`/api/campaigns/${encodeURIComponent(campaign)}/chat/events`);
}

async function responseError(response: Response): Promise<ApiError> {
  let message = `Request failed with HTTP ${response.status}.`;
  try {
    const body = (await response.json()) as { error?: { message?: string } };
    if (typeof body.error?.message === "string") message = body.error.message;
  } catch {
    // Keep the generic HTTP message.
  }
  return new ApiError(response.status, "HTTP_ERROR", message);
}

export async function openChatEventStream(
  campaign: string,
  signal: AbortSignal,
  onEvent: (event: ChatEvent) => void,
): Promise<void> {
  const desktop = getDesktopConfig() !== undefined;
  const response = await fetch(chatEventUrl(campaign), {
    headers: { accept: "text/event-stream" },
    credentials: desktop ? "omit" : "same-origin",
    signal,
  });
  if (!response.ok) {
    if (response.status === 401) {
      window.dispatchEvent(new CustomEvent("roleplay:unauthorized"));
    }
    throw await responseError(response);
  }
  if (!response.body) return;
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let separator = buffer.indexOf("\n\n");
      while (separator >= 0) {
        const frame = buffer.slice(0, separator);
        buffer = buffer.slice(separator + 2);
        const data = frame
          .split("\n")
          .filter((line) => line.startsWith("data:"))
          .map((line) => line.slice(5).trimStart())
          .join("\n");
        if (data) {
          try {
            const parsed = chatEventSchema.safeParse(JSON.parse(data));
            if (parsed.success) onEvent(parsed.data);
          } catch {
            // Ignore malformed or heartbeat frames.
          }
        }
        separator = buffer.indexOf("\n\n");
      }
    }
  } finally {
    reader.releaseLock();
  }
}
