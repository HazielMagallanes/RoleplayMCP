import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import "../src/i18n";
import {
  ApiError,
  cancelChatForm,
  clearSession,
  createSession,
  getChatState,
  getSession,
  getWorld,
  interruptChat,
  linkChatSession,
  listCharacters,
  listChatSessions,
  listEvents,
  listFactions,
  listItems,
  listSkills,
  removeImage,
  replyChatForm,
  replyChatPermission,
  sendChatMessage,
  updateSettings,
  updateTheme,
  uploadImage,
} from "../src/lib/api";
import { ErrorBoundary } from "../src/components/ErrorBoundary";
import { desktopLogPath } from "../src/lib/backend";
import { campaignDetail } from "./fixtures";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  delete (globalThis as { __ROLEPLAY_DESKTOP__?: unknown }).__ROLEPLAY_DESKTOP__;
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
    await updateSettings("demo", { imageAllowedHosts: ["cdn.example.com"] });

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

    const hostSettingsInit = fetchMock.mock.calls[3]?.[1];
    expect(hostSettingsInit?.body).toBe(JSON.stringify({ imageAllowedHosts: ["cdn.example.com"] }));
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

describe("API client edge paths", () => {
  it("stores candidate lists on ApiError", () => {
    const error = new ApiError(409, "AMBIGUOUS", "Several matches.", [{ id: "one", name: "Kael" }]);
    expect(error.candidates).toEqual([{ id: "one", name: "Kael" }]);
  });

  it("clears sessions and uploads multipart images", async () => {
    const image = {
      id: "00000000-0000-4000-8000-000000000006",
      kind: "portrait",
      origin: "upload",
      width: 100,
      height: 100,
      variants: {},
      sourceUrl: null,
      sourcePage: null,
      credit: null,
    };
    const fetchMock = vi.fn(async (input: RequestInfo | URL, _init?: RequestInit) => {
      const url = requestUrl(input);
      if (url.endsWith("/api/images")) return jsonResponse({ image }, 201);
      return jsonResponse({ ok: true });
    });
    vi.stubGlobal("fetch", fetchMock);

    await clearSession();
    expect(fetchMock.mock.calls[0]?.[0]).toBe("/api/session");
    expect(fetchMock.mock.calls[0]?.[1]?.method).toBe("DELETE");

    const file = new File(["image"], "portrait.png", { type: "image/png" });
    await expect(
      uploadImage({ campaign: "demo", entityType: "character", entity: "Kael", file }),
    ).resolves.toEqual({ image });
    const body = fetchMock.mock.calls[1]?.[1]?.body as FormData;
    expect(body.get("campaign")).toBe("demo");
    expect(body.get("entityType")).toBe("character");
    expect(body.get("entity")).toBe("Kael");
    expect(body.get("file")).toBe(file);
    expect(fetchMock.mock.calls[1]?.[1]?.headers).toEqual({});
  });

  it("omits blank and undefined query parameters", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => jsonResponse({ items: [], nextCursor: null })),
    );
    await listCharacters("demo", { q: "", role: undefined, status: "", limit: undefined });
    const [input] = vi.mocked(fetch).mock.calls[0]!;
    expect(requestUrl(input)).toBe("/api/campaigns/demo/characters");
  });
});

describe("read helpers", () => {
  it("serializes filters, cursors and booleans", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, _init?: RequestInit) => {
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
    const consoleErrorSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    screen.getByRole("button", { name: "Retry" }).click();
    consoleErrorSpy.mockRestore();
    consoleError.mockRestore();
  });
});

describe("chat API client", () => {
  const chatState = {
    session: { id: "ses_1", title: "Chat", agent: "roleplay", model: null },
    messages: [
      { id: "msg_1", role: "user", text: "Hello", createdAt: 1 },
      { id: "msg_2", role: "assistant", text: "Hi", createdAt: 2 },
    ],
    permissions: [],
    forms: [],
    running: false,
  };

  it("reads chat state and serializes chat actions", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, _init?: RequestInit) => {
      const url = requestUrl(input);
      if (url.endsWith("/chat")) return jsonResponse(chatState);
      if (url.endsWith("/messages")) {
        return jsonResponse({ accepted: true, messageId: "msg_3", createdAt: 3 });
      }
      if (url.endsWith("/interrupt")) return jsonResponse({ interrupted: true });
      return jsonResponse({ ok: true });
    });
    vi.stubGlobal("fetch", fetchMock);

    await expect(getChatState("demo")).resolves.toEqual(chatState);
    await expect(sendChatMessage("demo", "  Continue  ")).resolves.toEqual({
      accepted: true,
      messageId: "msg_3",
      createdAt: 3,
    });
    await expect(interruptChat("demo")).resolves.toEqual({ interrupted: true });
    await expect(replyChatPermission("demo", "per 1", "always")).resolves.toEqual({ ok: true });
    await expect(replyChatForm("demo", "frm 1", { q0: "Blue", q1: 2 })).resolves.toEqual({
      ok: true,
    });
    await expect(cancelChatForm("demo", "frm 1", "not now")).resolves.toEqual({ ok: true });
    await expect(cancelChatForm("demo", "frm 1")).resolves.toEqual({ ok: true });

    const urls = fetchMock.mock.calls.map(([input]) => requestUrl(input));
    expect(urls).toEqual([
      "/api/campaigns/demo/chat",
      "/api/campaigns/demo/chat/messages",
      "/api/campaigns/demo/chat/interrupt",
      "/api/campaigns/demo/chat/permissions/per%201",
      "/api/campaigns/demo/chat/forms/frm%201",
      "/api/campaigns/demo/chat/forms/frm%201/cancel",
      "/api/campaigns/demo/chat/forms/frm%201/cancel",
    ]);
    expect(fetchMock.mock.calls[1]?.[1]).toMatchObject({
      method: "POST",
      body: JSON.stringify({ text: "Continue" }),
    });
    expect(fetchMock.mock.calls[3]?.[1]).toMatchObject({
      method: "POST",
      body: JSON.stringify({ decision: "always" }),
    });
    expect(fetchMock.mock.calls[4]?.[1]).toMatchObject({
      method: "POST",
      body: JSON.stringify({ answer: { q0: "Blue", q1: 2 } }),
    });
    expect(fetchMock.mock.calls[5]?.[1]).toMatchObject({
      method: "POST",
      body: JSON.stringify({ message: "not now" }),
    });
    expect(fetchMock.mock.calls[6]?.[1]).toMatchObject({
      method: "POST",
      body: JSON.stringify({}),
    });
  });

  it("rejects malformed chat responses and trims message input", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => jsonResponse({ session: { id: "missing-fields" } })),
    );
    await expect(getChatState("demo")).rejects.toMatchObject({
      code: "INVALID_RESPONSE",
    });
    expect(() => sendChatMessage("demo", "   ")).toThrow();
  });

  it("lists candidate OpenCode sessions and links existing or new sessions", async () => {
    const candidate = {
      id: "ses_candidate",
      title: "Harbor",
      agent: "roleplay",
      model: { providerID: "p", id: "m" },
      createdAt: 10,
      updatedAt: 20,
      directory: "/campaigns",
      running: false,
      linkedCampaign: null,
    };
    const linkedState = { ...chatState, session: null, messages: [], permissions: [], forms: [] };
    const fetchMock = vi.fn(async (input: RequestInfo | URL, _init?: RequestInit) => {
      const url = requestUrl(input);
      if (url.includes("/chat/sessions")) {
        return jsonResponse({ sessions: [candidate], nextCursor: "next" });
      }
      return jsonResponse(linkedState);
    });
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      listChatSessions("demo", { q: "har bor", limit: 10, cursor: "cur" }),
    ).resolves.toEqual({ sessions: [candidate], nextCursor: "next" });
    await expect(
      linkChatSession("demo", { mode: "existing", sessionId: "  ses_candidate  " }),
    ).resolves.toEqual(linkedState);
    await expect(linkChatSession("demo", { mode: "new" })).resolves.toEqual(linkedState);

    const urls = fetchMock.mock.calls.map(([input]) => requestUrl(input));
    expect(urls[0]).toBe("/api/campaigns/demo/chat/sessions?q=har+bor&limit=10&cursor=cur");
    expect(urls[1]).toBe("/api/campaigns/demo/chat/session");
    expect(urls[2]).toBe("/api/campaigns/demo/chat/session");
    expect(fetchMock.mock.calls[1]?.[1]).toMatchObject({
      method: "POST",
      body: JSON.stringify({ mode: "existing", sessionId: "ses_candidate" }),
    });
    expect(fetchMock.mock.calls[2]?.[1]).toMatchObject({
      method: "POST",
      body: JSON.stringify({ mode: "new" }),
    });

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => jsonResponse({ sessions: [{ id: "bad" }], nextCursor: null })),
    );
    await expect(listChatSessions("demo")).rejects.toMatchObject({ code: "INVALID_RESPONSE" });
  });
});

describe("desktop runtime API client", () => {
  it("uses the injected loopback API origin and omits credentials", async () => {
    expect(desktopLogPath()).toBeUndefined();
    (
      globalThis as { __ROLEPLAY_DESKTOP__?: { apiBaseUrl: string; logPath?: string } }
    ).__ROLEPLAY_DESKTOP__ = {
      apiBaseUrl: "http://127.0.0.1:51234/",
      logPath: "/tmp/roleplay-data/desktop.log",
    };
    expect(desktopLogPath()).toBe("/tmp/roleplay-data/desktop.log");
    const fetchMock = vi.fn(async () =>
      jsonResponse({ tokenRequired: false, authenticated: true }),
    );
    vi.stubGlobal("fetch", fetchMock);
    await expect(getSession()).resolves.toEqual({ tokenRequired: false, authenticated: true });
    expect(fetchMock).toHaveBeenCalledWith(
      "http://127.0.0.1:51234/api/session",
      expect.objectContaining({ credentials: "omit" }),
    );
  });

  it("retries session discovery while the desktop sidecar is booting", async () => {
    (globalThis as { __ROLEPLAY_DESKTOP__?: { apiBaseUrl: string } }).__ROLEPLAY_DESKTOP__ = {
      apiBaseUrl: "http://127.0.0.1:51234",
    };
    const fetchMock = vi
      .fn()
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockResolvedValueOnce(jsonResponse({ tokenRequired: false, authenticated: true }));
    vi.stubGlobal("fetch", fetchMock);
    await expect(getSession()).resolves.toEqual({ tokenRequired: false, authenticated: true });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("does not retry API errors and fails after the desktop boot timeout", async () => {
    (globalThis as { __ROLEPLAY_DESKTOP__?: { apiBaseUrl: string } }).__ROLEPLAY_DESKTOP__ = {
      apiBaseUrl: "http://127.0.0.1:51234",
    };
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        jsonResponse({ error: { code: "UNAUTHORIZED", message: "Invalid token." } }, 401),
      ),
    );
    await expect(getSession()).rejects.toMatchObject({ status: 401, code: "UNAUTHORIZED" });

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Promise.reject(new TypeError("Failed to fetch"))),
    );
    const now = vi.spyOn(Date, "now").mockReturnValueOnce(0).mockReturnValueOnce(60_000);
    await expect(getSession()).rejects.toThrow("Failed to fetch");
    expect(now).toHaveBeenCalledTimes(2);
  });
});
