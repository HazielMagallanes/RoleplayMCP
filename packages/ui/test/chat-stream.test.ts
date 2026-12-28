import { afterEach, describe, expect, it, vi } from "vitest";
import type { ChatEvent } from "@roleplay/contracts";
import { openChatEventStream } from "../src/lib/chat-stream";

class FakeEventSource {
  static instances: FakeEventSource[] = [];
  readonly url: string;
  closed = false;
  onmessage: ((event: MessageEvent<string>) => void) | null = null;
  onerror: ((event: Event) => void) | null = null;

  constructor(url: string) {
    this.url = url;
    FakeEventSource.instances.push(this);
  }

  close(): void {
    this.closed = true;
  }

  emit(data: string): void {
    this.onmessage?.(new MessageEvent("message", { data }));
  }

  fail(): void {
    this.onerror?.(new Event("error"));
  }
}

afterEach(() => {
  vi.unstubAllGlobals();
  FakeEventSource.instances = [];
  delete (globalThis as { __ROLEPLAY_DESKTOP__?: unknown }).__ROLEPLAY_DESKTOP__;
});

describe("openChatEventStream", () => {
  it("parses valid events, ignores malformed frames and closes on abort", async () => {
    vi.stubGlobal("EventSource", FakeEventSource);
    const events: ChatEvent[] = [];
    const controller = new AbortController();
    const stream = openChatEventStream("a b/c", controller.signal, (event) => events.push(event));

    expect(FakeEventSource.instances).toHaveLength(1);
    const source = FakeEventSource.instances[0]!;
    expect(source.url).toBe("/api/campaigns/a%20b%2Fc/chat/events");
    source.emit('{"type":"status","running":true}');
    source.emit('{"type":"text","messageId":"m1","delta":"Hi"}');
    source.emit("not json");
    source.emit('{"type":"unknown"}');
    expect(events).toEqual([
      { type: "status", running: true },
      { type: "text", messageId: "m1", delta: "Hi" },
    ]);

    controller.abort();
    await stream;
    expect(source.closed).toBe(true);
    source.fail();
  });

  it("uses the desktop loopback URL and rejects on stream errors", async () => {
    (globalThis as { __ROLEPLAY_DESKTOP__?: { apiBaseUrl: string } }).__ROLEPLAY_DESKTOP__ = {
      apiBaseUrl: "http://127.0.0.1:51234",
    };
    vi.stubGlobal("EventSource", FakeEventSource);
    const stream = openChatEventStream("demo", new AbortController().signal, vi.fn());
    const source = FakeEventSource.instances[0]!;
    expect(source.url).toBe("http://127.0.0.1:51234/api/campaigns/demo/chat/events");
    source.fail();
    await expect(stream).rejects.toThrow("The chat event stream disconnected.");
    expect(source.closed).toBe(true);
    source.fail();
  });

  it("returns immediately without creating a source when already aborted", async () => {
    const Ctor = vi.fn();
    vi.stubGlobal("EventSource", Ctor);
    const controller = new AbortController();
    controller.abort();
    await openChatEventStream("demo", controller.signal, vi.fn());
    expect(Ctor).not.toHaveBeenCalled();
  });
});
