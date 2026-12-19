import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import "../src/i18n";
import {
  ApiError,
  createSession,
  getSession,
  getWorld,
  listCharacters,
  listEvents,
  listFactions,
  listItems,
  listSkills,
  removeImage,
  updateSettings,
  updateTheme,
} from "../src/lib/api";
import { ErrorBoundary } from "../src/components/ErrorBoundary";
import { campaignDetail } from "./fixtures";

afterEach(() => {
  vi.unstubAllGlobals();
});

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function requestUrl(input: RequestInfo | URL): string {
  if (typeof input === "string") return input;
  if (input instanceof URL) return input.toString();
  return input.url;
}

describe("API client", () => {
  it("surfaces the server error message for a rate limit", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        jsonResponse(
          { error: { code: "RATE_LIMITED", message: "Too many requests; retry shortly." } },
          429,
        ),
      ),
    );

    const error = await createSession("secret").catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({
      status: 429,
      code: "RATE_LIMITED",
      message: "Too many requests; retry shortly.",
    });
  });

  it("validates successful response payloads", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => jsonResponse({ tokenRequired: true, authenticated: false })),
    );
    await expect(getSession()).resolves.toEqual({
      tokenRequired: true,
      authenticated: false,
    });

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => jsonResponse({ tokenRequired: true })),
    );
    await expect(getSession()).rejects.toThrow();
  });

  it("serializes JSON mutations and image deletion requests", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, _init?: RequestInit) => {
      const url = requestUrl(input);
      if (url.endsWith("/images/character/Mira%20Voss")) return jsonResponse({ ok: true });
      return jsonResponse({ campaign: campaignDetail });
    });
    vi.stubGlobal("fetch", fetchMock);

    await updateSettings("demo", { autoImagesEnabled: false });
    await updateTheme("demo", { preset: "ember" });
    await removeImage({ campaign: "demo", entityType: "character", entity: "Mira Voss" });

    const settingsInit = fetchMock.mock.calls[0]?.[1];
    expect(settingsInit?.method).toBe("PATCH");
    expect(settingsInit?.body).toBe(JSON.stringify({ autoImagesEnabled: false }));
    expect(settingsInit?.headers).toMatchObject({ "content-type": "application/json" });

    const themeInit = fetchMock.mock.calls[1]?.[1];
    expect(themeInit?.body).toBe(JSON.stringify({ theme: { preset: "ember" } }));

    const removeInit = fetchMock.mock.calls[2]?.[1];
    expect(requestUrl(fetchMock.mock.calls[2]![0])).toBe(
      "/api/campaigns/demo/images/character/Mira%20Voss",
    );
    expect(removeInit?.method).toBe("DELETE");
  });

  it("dispatches an unauthorized event for expired sessions, but not for session login failures", async () => {
    const listener = vi.fn();
    window.addEventListener("roleplay:unauthorized", listener);
    try {
      vi.stubGlobal(
        "fetch",
        vi.fn(async () =>
          jsonResponse({ error: { code: "UNAUTHORIZED", message: "Expired." } }, 401),
        ),
      );
      await expect(listCharacters("demo")).rejects.toMatchObject({
        status: 401,
        code: "UNAUTHORIZED",
      });
      expect(listener).toHaveBeenCalledTimes(1);

      await expect(createSession("wrong")).rejects.toMatchObject({ status: 401 });
      expect(listener).toHaveBeenCalledTimes(1);
    } finally {
      window.removeEventListener("roleplay:unauthorized", listener);
    }
  });

  it("keeps a generic error when an error response is not JSON", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("gateway failed", { status: 502 })),
    );
    await expect(listSkills("demo")).rejects.toMatchObject({
      status: 502,
      code: "HTTP_ERROR",
      message: "Request failed with HTTP 502.",
    });
  });
});

describe("read helpers", () => {
  it("serializes filters, cursors and booleans", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = requestUrl(input);
      if (url.startsWith("/api/campaigns/demo/world")) {
        return jsonResponse({ sections: [] });
      }
      return jsonResponse({ items: [], nextCursor: null });
    });
    vi.stubGlobal("fetch", fetchMock);

    await listCharacters("demo", { q: "a b", role: "pc", limit: 10, cursor: "next" });
    await listItems("demo", { q: "sword", type: "weapon" });
    await listSkills("demo", { limit: 5 });
    await listFactions("demo", { status: "active" });
    await listEvents("demo", { includeTurns: true, kind: "turn" });
    await getWorld("demo");

    const urls = fetchMock.mock.calls.map(([input]) => requestUrl(input));
    expect(urls[0]).toContain("q=a+b");
    expect(urls[0]).toContain("role=pc");
    expect(urls[0]).toContain("cursor=next");
    expect(urls[1]).toContain("type=weapon");
    expect(urls[4]).toContain("includeTurns=true");
    expect(urls[4]).toContain("kind=turn");
  });
});

describe("ErrorBoundary", () => {
  it("renders a recoverable fallback when a child throws", () => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
    function Boom(): never {
      throw new Error("render failed");
    }

    render(
      <ErrorBoundary>
        <Boom />
      </ErrorBoundary>,
    );

    expect(screen.getByRole("alert")).toHaveTextContent(/could not be rendered/i);
    consoleError.mockRestore();
  });
});
