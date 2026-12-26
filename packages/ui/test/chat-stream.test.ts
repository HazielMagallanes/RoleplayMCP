import { afterEach, describe, expect, it, vi } from "vitest";
import type { ChatEvent } from "@roleplay/contracts";
import { ApiError } from "../src/lib/api";
import { openChatEventStream } from "../src/lib/chat-stream";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  delete (globalThis as { __ROLEPLAY_DESKTOP__?: unknown }).__ROLEPLAY_DESKTOP__;
});

function streamResponse(chunks: (string | Uint8Array)[], status = 200): Response {
  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(typeof chunk === "string" ? encoder.encode(chunk) : chunk);
      }
      controller.close();
    },
  });
  return new Response(body, { status, headers: { "content-type": "text/event-stream" } });
}

describe("openChatEventStream", () => {
  it("parses SSE frames split across chunks and ignores noise", async () => {
    const fetchMock = vi.fn(async () =>
      streamResponse([
        ": heartbeat\n\n",
        'data: {"type":"status",',
        '"running":true}\n\n',
        'data: {"type":"text",\ndata: "messageId":"m1","delta":"Hi"}\n\n',
        "data: {broken json\n\n",
        'data: {"type":"unknown"}\n\n',
        'data: {"type":"status","running":false}\n\ndata: {"type":"text"',
      ]),
    );
    vi.stubGlobal("fetch", fetchMock);
    const events: ChatEvent[] = [];
    const controller = new AbortController();
    await openChatEventStream("a b/c", controller.signal, (event) => events.push(event));

    expect(events).toEqual([
      { type: "status", running: true },
      { type: "text", messageId: "m1", delta: "Hi" },
      { type: "status", running: false },
    ]);
    expect(fetchMock).toHaveBeenCalledWith("/api/campaigns/a%20b%2Fc/chat/events", {
      headers: { accept: "text/event-stream" },
      credentials: "same-origin",
      signal: controller.signal,
    });
  });

  it("uses desktop loopback URLs without credentials", async () => {
    (globalThis as { __ROLEPLAY_DESKTOP__?: { apiBaseUrl: string } }).__ROLEPLAY_DESKTOP__ = {
      apiBaseUrl: "http://127.0.0.1:51234",
    };
    const fetchMock = vi.fn(async () => streamResponse([]));
    vi.stubGlobal("fetch", fetchMock);
    await openChatEventStream("demo", new AbortController().signal, vi.fn());
    expect(fetchMock).toHaveBeenCalledWith(
      "http://127.0.0.1:51234/api/campaigns/demo/chat/events",
      expect.objectContaining({ credentials: "omit" }),
    );
  });

  it("returns without events when the response has no body", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(null, { status: 200 })),
    );
    const onEvent = vi.fn();
    await openChatEventStream("demo", new AbortController().signal, onEvent);
    expect(onEvent).not.toHaveBeenCalled();
  });

  it("maps HTTP failures to ApiError and dispatches unauthorized events", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(JSON.stringify({ error: { message: "OpenCode is not running." } }), {
            status: 503,
            headers: { "content-type": "application/json" },
          }),
      ),
    );
    await expect(
      openChatEventStream("demo", new AbortController().signal, vi.fn()),
    ).rejects.toMatchObject({
      name: "ApiError",
      status: 503,
      message: "OpenCode is not running.",
    });

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("gateway failure", { status: 502 })),
    );
    const fallback = await openChatEventStream("demo", new AbortController().signal, vi.fn()).catch(
      (error: unknown) => error,
    );
    expect(fallback).toBeInstanceOf(ApiError);
    expect(fallback).toMatchObject({
      status: 502,
      message: "Request failed with HTTP 502.",
    });

    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(JSON.stringify({ error: {} }), {
            status: 500,
            headers: { "content-type": "application/json" },
          }),
      ),
    );
    await expect(
      openChatEventStream("demo", new AbortController().signal, vi.fn()),
    ).rejects.toMatchObject({ message: "Request failed with HTTP 500." });

    const listener = vi.fn();
    window.addEventListener("roleplay:unauthorized", listener);
    try {
      vi.stubGlobal(
        "fetch",
        vi.fn(
          async () =>
            new Response(JSON.stringify({ error: { message: "Expired." } }), {
              status: 401,
              headers: { "content-type": "application/json" },
            }),
        ),
      );
      await expect(
        openChatEventStream("demo", new AbortController().signal, vi.fn()),
      ).rejects.toMatchObject({ status: 401 });
      expect(listener).toHaveBeenCalledTimes(1);
    } finally {
      window.removeEventListener("roleplay:unauthorized", listener);
    }
  });

  it("propagates network and stream read failures", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new Error("network down");
      }),
    );
    await expect(
      openChatEventStream("demo", new AbortController().signal, vi.fn()),
    ).rejects.toThrow("network down");

    const broken = new ReadableStream<Uint8Array>({
      pull(controller) {
        controller.error(new Error("stream broken"));
      },
    });
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(broken, { status: 200 })),
    );
    await expect(
      openChatEventStream("demo", new AbortController().signal, vi.fn()),
    ).rejects.toThrow("stream broken");

    const controller = new AbortController();
    controller.abort();
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new DOMException("Aborted", "AbortError");
      }),
    );
    await expect(openChatEventStream("demo", controller.signal, vi.fn())).rejects.toThrow(
      "Aborted",
    );
  });
});
