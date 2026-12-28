import { chatEventSchema, type ChatEvent } from "@roleplay/contracts";
import { backendUrl } from "./backend.js";

function chatEventUrl(campaign: string): string {
  return backendUrl(`/api/campaigns/${encodeURIComponent(campaign)}/chat/events`);
}

export function openChatEventStream(
  campaign: string,
  signal: AbortSignal,
  onEvent: (event: ChatEvent) => void,
): Promise<void> {
  if (signal.aborted) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const source = new EventSource(chatEventUrl(campaign));
    let settled = false;
    const finish = (error?: Error) => {
      if (settled) return;
      settled = true;
      signal.removeEventListener("abort", onAbort);
      source.close();
      if (error) reject(error);
      else resolve();
    };
    const onAbort = () => finish();
    signal.addEventListener("abort", onAbort, { once: true });
    source.onmessage = (message) => {
      try {
        const parsed = chatEventSchema.safeParse(JSON.parse(String(message.data)));
        if (parsed.success) onEvent(parsed.data);
      } catch {
        // Ignore malformed frames or server heartbeats.
      }
    };
    source.onerror = () => {
      finish(new Error("The chat event stream disconnected."));
    };
  });
}
