import { EventEmitter } from "node:events";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const requestMock = vi.fn();
const lookupMock = vi.fn();

vi.mock("node:https", () => ({ request: requestMock }));
vi.mock("node:dns/promises", () => ({ lookup: lookupMock }));

const { downloadImage, extractImageFromPage, imageDownloadInternals } =
  await import("../src/media/download.js");

interface FakeRequest extends EventEmitter {
  destroy: (error?: Error) => void;
  end: () => void;
}

interface FakeResponse extends EventEmitter {
  statusCode?: number;
  headers: Record<string, string>;
  resume: ReturnType<typeof vi.fn>;
  destroy: (error?: Error) => void;
}

type ResponseCallback = (response: FakeResponse) => void;

function fakeResponse(overrides: Partial<FakeResponse> = {}): FakeResponse {
  const response = new EventEmitter() as FakeResponse;
  response.statusCode = 200;
  response.headers = { "content-type": "image/webp" };
  response.resume = vi.fn();
  response.destroy = (error?: Error) => {
    if (error) response.emit("error", error);
  };
  Object.assign(response, overrides);
  return response;
}

function nextRequest(
  handler: (request: FakeRequest, callback: ResponseCallback, options: unknown) => void,
): void {
  requestMock.mockImplementationOnce(
    (_url: URL, options: unknown, callback: ResponseCallback): FakeRequest => {
      const request = new EventEmitter() as FakeRequest;
      request.destroy = (error?: Error) => {
        if (error) request.emit("error", error);
      };
      request.end = () => undefined;
      handler(request, callback, options);
      return request;
    },
  );
}

function replyWith(reply: {
  statusCode?: number;
  headers?: Record<string, string>;
  chunks?: Buffer[];
  failWith?: Error;
}): void {
  nextRequest((request, callback, options) => {
    if (options && typeof options === "object" && "headers" in options) {
      // Capture options for assertions through requestMock calls.
    }
    queueMicrotask(() => {
      if (reply.failWith) {
        request.emit("error", reply.failWith);
        return;
      }
      const response = fakeResponse({
        statusCode: reply.statusCode ?? 200,
        headers: reply.headers ?? { "content-type": "image/webp" },
      });
      callback(response);
      for (const chunk of reply.chunks ?? []) response.emit("data", chunk);
      response.emit("end");
    });
  });
}

beforeEach(() => {
  requestMock.mockReset();
  lookupMock.mockReset();
  lookupMock.mockResolvedValue([{ address: "93.184.216.34", family: 4 }]);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("image download edge paths", () => {
  it("wraps DNS errors and dead-line expiration paths", async () => {
    lookupMock.mockRejectedValueOnce(new Error("dns failed"));
    await expect(downloadImage("https://example.com/x", { totalTimeoutMs: 1_000 })).rejects.toThrow(
      "dns failed",
    );
    lookupMock.mockRejectedValueOnce("dns string");
    await expect(downloadImage("https://example.com/x", { totalTimeoutMs: 1_000 })).rejects.toThrow(
      "dns string",
    );
    expect(imageDownloadInternals.isPublicAddress("not-an-ip")).toBe(false);
    await expect(downloadImage("https://93.184.216.34/x", { allowedHosts: [] })).rejects.toThrow(
      /not allowed/,
    );
    await expect(downloadImage("https://93.184.216.34/x", { totalTimeoutMs: 0 })).rejects.toThrow(
      /timed out/,
    );
    await expect(
      extractImageFromPage("https://example.com/page", { totalTimeoutMs: 0 }),
    ).rejects.toThrow(/timed out/);
  });

  it("supports public IPv6 literals and resolves IPv6 DNS answers", async () => {
    replyWith({ chunks: [Buffer.from("v6")] });
    await expect(
      downloadImage("https://[2606:2800:220:1:248:1893:25c8:1946]/image.webp"),
    ).resolves.toEqual(Buffer.from("v6"));

    lookupMock.mockResolvedValue([{ address: "2606:2800:220:1:248:1893:25c8:1946", family: 6 }]);
    const resolved = await imageDownloadInternals.resolvePublicHttpsUrl(
      "https://example.com/image.webp",
    );
    expect(resolved).toMatchObject({
      address: "2606:2800:220:1:248:1893:25c8:1946",
      family: 6,
    });
  });

  it("extracts Open Graph image URLs from pages with defaults and explicit options", async () => {
    replyWith({
      headers: { "content-type": "text/html; charset=utf-8" },
      chunks: [Buffer.from('<meta property="og:image" content="https://cdn.example/img.png">')],
    });
    await expect(extractImageFromPage("https://93.184.216.34/page")).resolves.toBe(
      "https://cdn.example/img.png",
    );
    const firstOptions = requestMock.mock.calls[0]?.[1] as {
      headers: Record<string, string>;
    };
    expect(firstOptions.headers.accept).toBe("text/html");

    replyWith({
      headers: { "content-type": "text/html" },
      chunks: [Buffer.from('<meta property="og:image" content="/og.png">')],
    });
    await expect(
      extractImageFromPage("https://93.184.216.34/page", {
        totalTimeoutMs: 1_000,
        allowedHosts: ["93.184.216.34"],
      }),
    ).resolves.toBe("https://93.184.216.34/og.png");

    replyWith({
      headers: { "content-type": "text/html" },
      chunks: [Buffer.from("<html><body>no image</body></html>")],
    });
    await expect(extractImageFromPage("https://93.184.216.34/page")).rejects.toThrow(
      /does not expose/,
    );
  });

  it("rejects an immediate request deadline and supports request timeout events", async () => {
    let clockCalls = 0;
    vi.spyOn(Date, "now").mockImplementation(() => {
      clockCalls += 1;
      return clockCalls <= 2 ? 1_000 : 5_000;
    });
    await expect(
      downloadImage("https://93.184.216.34/image.webp", { totalTimeoutMs: 100 }),
    ).rejects.toThrow(/timed out/);
    vi.restoreAllMocks();

    vi.useFakeTimers();
    let captured: FakeRequest | undefined;
    nextRequest((request) => {
      captured = request;
    });
    const promise = downloadImage("https://93.184.216.34/image.webp", {
      totalTimeoutMs: 500,
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(captured).toBeDefined();
    captured!.emit("timeout");
    await expect(promise).rejects.toThrow(/timed out/);
    await vi.advanceTimersByTimeAsync(600);
  });

  it("rejects response callbacks after the deadline and handles settled resolution", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(0));
    let callback: ResponseCallback | undefined;
    nextRequest((_request, cb) => {
      callback = cb;
    });
    const promise = downloadImage("https://93.184.216.34/image.webp", {
      totalTimeoutMs: 100,
    });
    await vi.advanceTimersByTimeAsync(0);
    const late = fakeResponse();
    vi.setSystemTime(new Date(200));
    callback!(late);
    expect(late.resume).toHaveBeenCalled();
    await expect(promise).rejects.toThrow(/timed out/);
    await vi.advanceTimersByTimeAsync(100);

    vi.setSystemTime(new Date(0));
    let secondCallback: ResponseCallback | undefined;
    let secondRequest: FakeRequest | undefined;
    nextRequest((request, cb) => {
      secondRequest = request;
      secondCallback = cb;
    });
    const early = downloadImage("https://93.184.216.34/image.webp", {
      totalTimeoutMs: 100,
    });
    await vi.advanceTimersByTimeAsync(0);
    secondRequest!.emit("error", new Error("early error"));
    await expect(early).rejects.toThrow("early error");
    const settledResponse = fakeResponse();
    secondCallback!(settledResponse);
    settledResponse.emit("end");
    await vi.advanceTimersByTimeAsync(100);
  });

  it("validates response status, headers and stream errors", async () => {
    nextRequest((_request, callback) => {
      queueMicrotask(() => {
        const response = fakeResponse({ statusCode: undefined });
        response.headers = { "content-type": "image/webp" };
        callback(response);
      });
    });
    await expect(downloadImage("https://93.184.216.34/image.webp")).rejects.toThrow(/HTTP 0/);

    nextRequest((_request, callback) => {
      queueMicrotask(() => {
        const response = fakeResponse({ headers: {} });
        callback(response);
        response.emit("end");
      });
    });
    await expect(downloadImage("https://93.184.216.34/image.webp")).rejects.toThrow(
      /received unknown/,
    );

    nextRequest((_request, callback) => {
      queueMicrotask(() => {
        const response = fakeResponse();
        callback(response);
        response.emit("error", new Error("stream broke"));
      });
    });
    await expect(downloadImage("https://93.184.216.34/image.webp")).rejects.toThrow("stream broke");
  });

  it("rejects late chunks, oversized chunks and late end events", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(0));
    let lateDataCallback: ResponseCallback | undefined;
    nextRequest((_request, callback) => {
      lateDataCallback = callback;
    });
    const lateData = downloadImage("https://93.184.216.34/image.webp", {
      totalTimeoutMs: 100,
    });
    await vi.advanceTimersByTimeAsync(0);
    const dataResponse = fakeResponse();
    lateDataCallback!(dataResponse);
    vi.setSystemTime(new Date(200));
    dataResponse.emit("data", Buffer.from("x"));
    await expect(lateData).rejects.toThrow(/timed out/);
    await vi.advanceTimersByTimeAsync(100);

    vi.setSystemTime(new Date(0));
    let lateEndCallback: ResponseCallback | undefined;
    nextRequest((_request, callback) => {
      lateEndCallback = callback;
    });
    const lateEnd = downloadImage("https://93.184.216.34/image.webp", {
      totalTimeoutMs: 100,
    });
    await vi.advanceTimersByTimeAsync(0);
    const endResponse = fakeResponse();
    lateEndCallback!(endResponse);
    vi.setSystemTime(new Date(200));
    endResponse.emit("end");
    await expect(lateEnd).rejects.toThrow(/timed out/);
    await vi.advanceTimersByTimeAsync(100);

    vi.useRealTimers();
    nextRequest((_request, callback) => {
      queueMicrotask(() => {
        const response = fakeResponse();
        callback(response);
        response.emit("data", Buffer.alloc(20 * 1024 * 1024 + 1));
      });
    });
    await expect(downloadImage("https://93.184.216.34/image.webp")).rejects.toThrow(/too large/);
  });
});
