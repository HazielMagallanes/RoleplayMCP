import { EventEmitter } from "node:events";
import { beforeEach, describe, expect, it, vi } from "vitest";

const requestMock = vi.fn();
const lookupMock = vi.fn();

vi.mock("node:https", () => ({ request: requestMock }));
vi.mock("node:dns/promises", () => ({ lookup: lookupMock }));

const { downloadImage } = await import("../src/media/download.js");

interface FakeRequest extends EventEmitter {
  destroy: (error?: Error) => void;
  end: () => void;
}

interface FakeResponse extends EventEmitter {
  statusCode: number;
  headers: Record<string, string>;
  resume: () => void;
  destroy: (error?: Error) => void;
}

interface MockReply {
  statusCode?: number;
  headers?: Record<string, string>;
  chunks?: Buffer[];
  failWith?: Error;
}

function replyNext(reply: MockReply): void {
  requestMock.mockImplementationOnce(
    (_url: URL, _options: unknown, callback: (response: FakeResponse) => void): FakeRequest => {
      const request = new EventEmitter() as FakeRequest;
      request.destroy = (error?: Error) => {
        if (error) request.emit("error", error);
      };
      request.end = () => {
        queueMicrotask(() => {
          if (reply.failWith) {
            request.emit("error", reply.failWith);
            return;
          }
          const response = new EventEmitter() as FakeResponse;
          response.statusCode = reply.statusCode ?? 200;
          response.headers = reply.headers ?? { "content-type": "image/webp" };
          response.resume = () => undefined;
          response.destroy = (error?: Error) => {
            if (error) response.emit("error", error);
          };
          callback(response);
          for (const chunk of reply.chunks ?? []) response.emit("data", chunk);
          response.emit("end");
        });
      };
      return request;
    },
  );
}

beforeEach(() => {
  requestMock.mockReset();
  lookupMock.mockReset();
  lookupMock.mockResolvedValue([{ address: "93.184.216.34", family: 4 }]);
});

describe("image download URL and host policy", () => {
  it.each([
    ["not a URL", /not a valid URL/i],
    ["http://93.184.216.34/image.webp", /only https/i],
    ["https://user:secret@93.184.216.34/image.webp", /must not contain credentials/i],
    ["https://localhost/image.webp", /private host/i],
    ["https://images.localhost/image.webp", /private host/i],
    ["https://127.0.0.1/image.webp", /private address/i],
    ["https://169.254.169.254/latest/meta-data", /private address/i],
    ["https://[::1]/image.webp", /private address/i],
    ["https://[::ffff:127.0.0.1]/image.webp", /private address/i],
  ])("rejects %s before opening a connection", async (url, message) => {
    await expect(downloadImage(url)).rejects.toThrow(message);
    expect(requestMock).not.toHaveBeenCalled();
  });

  it.each([
    ["cdn.example.com", true],
    ["example.com", true],
    ["a.b.example.com", true],
    ["notexample.com", false],
    ["example.com.evil.test", false],
    ["other.test", false],
  ])("evaluates wildcard host allowlist for %s", async (host, allowed) => {
    if (allowed) replyNext({ chunks: [Buffer.from("image")] });
    const promise = downloadImage(`https://${host}/image.webp`, {
      allowedHosts: ["*.example.com"],
    });
    if (allowed) {
      await expect(promise).resolves.toEqual(Buffer.from("image"));
    } else {
      await expect(promise).rejects.toThrow(/not allowed/i);
      expect(requestMock).not.toHaveBeenCalled();
    }
  });

  it("rejects when DNS returns no addresses", async () => {
    lookupMock.mockResolvedValue([]);
    await expect(downloadImage("https://empty.example/image.webp")).rejects.toThrow(
      /could not be resolved/i,
    );
    expect(requestMock).not.toHaveBeenCalled();
  });

  it("rejects when every DNS answer is private", async () => {
    lookupMock.mockResolvedValue([
      { address: "10.0.0.10", family: 4 },
      { address: "fd00::10", family: 6 },
    ]);
    await expect(downloadImage("https://internal.example/image.webp")).rejects.toThrow(
      /only to private addresses/i,
    );
    expect(requestMock).not.toHaveBeenCalled();
  });

  it("pins the connection to the first public DNS answer, skipping private answers", async () => {
    lookupMock.mockResolvedValue([
      { address: "10.0.0.10", family: 4 },
      { address: "93.184.216.34", family: 4 },
      { address: "2606:2800:220:1:248:1893:25c8:1946", family: 6 },
    ]);
    replyNext({ chunks: [Buffer.from("safe")] });

    await expect(downloadImage("https://mixed.example/image.webp")).resolves.toEqual(
      Buffer.from("safe"),
    );

    const options = requestMock.mock.calls[0]?.[1] as {
      lookup: (
        hostname: string,
        mode: { all?: boolean },
        callback: (...args: unknown[]) => void,
      ) => void;
      servername: string;
    };
    expect(options.servername).toBe("mixed.example");
    const allCallback = vi.fn();
    options.lookup("mixed.example", { all: true }, allCallback);
    expect(allCallback).toHaveBeenCalledWith(null, [{ address: "93.184.216.34", family: 4 }]);
    const oneCallback = vi.fn();
    options.lookup("mixed.example", {}, oneCallback);
    expect(oneCallback).toHaveBeenCalledWith(null, "93.184.216.34", 4);
  });
});

describe("image download response handling", () => {
  it("returns a successful image body and requests identity encoding", async () => {
    replyNext({ chunks: [Buffer.from("first-"), Buffer.from("second")] });
    await expect(
      downloadImage("https://93.184.216.34/image.webp", { allowedHosts: ["93.184.216.34"] }),
    ).resolves.toEqual(Buffer.from("first-second"));
    const options = requestMock.mock.calls[0]?.[1] as {
      headers: Record<string, string>;
      method: string;
    };
    expect(options.method).toBe("GET");
    expect(options.headers["accept-encoding"]).toBe("identity");
    expect(options.headers.accept).toBe("image/");
  });

  it("rejects non-success HTTP statuses", async () => {
    replyNext({ statusCode: 404, headers: {} });
    await expect(downloadImage("https://93.184.216.34/image.webp")).rejects.toThrow(/HTTP 404/);
  });

  it("rejects responses that are not declared as images", async () => {
    replyNext({ headers: { "content-type": "text/html" } });
    await expect(downloadImage("https://93.184.216.34/image.webp")).rejects.toThrow(
      /Expected image\/ content, received text\/html/i,
    );
  });

  it("accepts image content types case-insensitively", async () => {
    replyNext({
      headers: { "content-type": "IMAGE/PNG; charset=binary" },
      chunks: [Buffer.from("x")],
    });
    await expect(downloadImage("https://93.184.216.34/image.webp")).resolves.toEqual(
      Buffer.from("x"),
    );
  });

  it("rejects an early declared content-length above the download cap", async () => {
    replyNext({
      headers: { "content-type": "image/webp", "content-length": String(20 * 1024 * 1024 + 1) },
    });
    await expect(downloadImage("https://93.184.216.34/image.webp")).rejects.toThrow(/too large/i);
  });

  it("rejects a successful response with an empty body", async () => {
    replyNext({ chunks: [] });
    await expect(downloadImage("https://93.184.216.34/image.webp")).rejects.toThrow(/empty/i);
  });

  it("propagates connection failures as download errors", async () => {
    replyNext({ failWith: new Error("socket hang up") });
    await expect(downloadImage("https://93.184.216.34/image.webp")).rejects.toThrow(
      /socket hang up/,
    );
  });
});

describe("image download redirects", () => {
  it("resolves relative redirects and validates the final image", async () => {
    replyNext({ statusCode: 302, headers: { location: "/final.webp" } });
    replyNext({ chunks: [Buffer.from("redirected")] });
    await expect(
      downloadImage("https://93.184.216.34/start", { allowedHosts: ["93.184.216.34"] }),
    ).resolves.toEqual(Buffer.from("redirected"));
    const redirectedUrl = requestMock.mock.calls[1]?.[0] as URL;
    expect(redirectedUrl.toString()).toBe("https://93.184.216.34/final.webp");
  });

  it("re-validates redirect targets against the host allowlist", async () => {
    replyNext({ statusCode: 301, headers: { location: "https://evil.example/image.webp" } });
    await expect(
      downloadImage("https://cdn.example.com/start", { allowedHosts: ["cdn.example.com"] }),
    ).rejects.toThrow(/not allowed/i);
    expect(requestMock).toHaveBeenCalledTimes(1);
  });

  it("re-validates redirect targets against private addresses", async () => {
    replyNext({ statusCode: 307, headers: { location: "https://127.0.0.1/private.webp" } });
    await expect(downloadImage("https://93.184.216.34/start")).rejects.toThrow(/private/i);
    expect(requestMock).toHaveBeenCalledTimes(1);
  });

  it("rejects a redirect response without a location header", async () => {
    replyNext({ statusCode: 302, headers: {} });
    await expect(downloadImage("https://93.184.216.34/start")).rejects.toThrow(/location/i);
  });

  it("reports a malformed redirect target as a download error", async () => {
    replyNext({ statusCode: 302, headers: { location: "https://[invalid" } });
    await expect(downloadImage("https://93.184.216.34/start")).rejects.toThrow(
      /redirect location is not a valid URL/i,
    );
  });

  it("rejects redirect chains longer than the configured limit", async () => {
    for (let index = 0; index < 4; index += 1) {
      replyNext({
        statusCode: 302,
        headers: { location: `/hop-${index + 1}.webp` },
      });
    }
    await expect(downloadImage("https://93.184.216.34/start")).rejects.toThrow(
      /too many image redirects/i,
    );
    expect(requestMock).toHaveBeenCalledTimes(4);
  });
});
