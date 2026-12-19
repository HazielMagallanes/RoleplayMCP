import { EventEmitter } from "node:events";
import { afterEach, describe, expect, it, vi } from "vitest";

const requestMock = vi.fn();
const lookupMock = vi.fn();

vi.mock("node:https", () => ({ request: requestMock }));
vi.mock("node:dns/promises", () => ({ lookup: lookupMock }));

const { downloadImage } = await import("../src/media/download.js");

afterEach(() => {
  vi.useRealTimers();
  vi.clearAllMocks();
});

describe("image download bounds", () => {
  it("aborts when the total deadline expires before a response ends", async () => {
    vi.useFakeTimers();
    requestMock.mockImplementation(() => {
      const request = new EventEmitter() as EventEmitter & {
        destroy: (error?: Error) => void;
        end: () => void;
      };
      request.destroy = (error?: Error) => {
        if (error) request.emit("error", error);
      };
      request.end = () => undefined;
      return request;
    });

    const promise = downloadImage("https://93.184.216.34/image.webp", { totalTimeoutMs: 100 });
    const rejection = expect(promise).rejects.toThrow(/timed out/i);
    await vi.advanceTimersByTimeAsync(101);
    await rejection;
  });

  it("rejects a host outside an explicit allowlist before DNS", async () => {
    await expect(
      downloadImage("https://evil.example/image.webp", { allowedHosts: ["cdn.example.com"] }),
    ).rejects.toThrow(/not allowed/i);
    expect(lookupMock).not.toHaveBeenCalled();
    expect(requestMock).not.toHaveBeenCalled();
  });

  it("still rejects private targets when no host allowlist is supplied", async () => {
    await expect(downloadImage("https://127.0.0.1/image.webp")).rejects.toThrow(/private/i);
    expect(lookupMock).not.toHaveBeenCalled();
    expect(requestMock).not.toHaveBeenCalled();
  });

  it("bounds DNS resolution by the same deadline", async () => {
    vi.useFakeTimers();
    lookupMock.mockImplementation(() => new Promise(() => undefined));

    const promise = downloadImage("https://example.com/image.webp", { totalTimeoutMs: 100 });
    const rejection = expect(promise).rejects.toThrow(/timed out/i);
    await vi.advanceTimersByTimeAsync(101);
    await rejection;
    expect(requestMock).not.toHaveBeenCalled();
  });
});
