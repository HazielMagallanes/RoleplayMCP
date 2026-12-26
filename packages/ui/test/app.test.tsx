import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { App } from "../src/App";
import "../src/i18n";
import * as api from "@/lib/api";
import {
  campaignOverview,
  campaignShell,
  campaignSummary,
  characterDetail,
  characterSummary,
  event,
  factionDetail,
  factionSummary,
  item,
  skill,
  worldSection,
} from "./fixtures";

vi.mock("@/components/CampaignLayout", async () => {
  const { Outlet } = await import("react-router-dom");
  return {
    CampaignLayout: Outlet,
    useCampaign: () => ({ campaign: "demo", detail: campaignShell }),
  };
});

vi.mock("@/lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof api>();
  return {
    ...actual,
    getSession: vi.fn(),
    createSession: vi.fn(),
    getCampaignMeta: vi.fn(),
    getCampaignOverview: vi.fn(),
    listCharacters: vi.fn(),
    getCharacter: vi.fn(),
    listItems: vi.fn(),
    listSkills: vi.fn(),
    listFactions: vi.fn(),
    getFaction: vi.fn(),
    listEvents: vi.fn(),
    getWorld: vi.fn(),
    listCampaigns: vi.fn(),
    updateTheme: vi.fn(),
  };
});

const scrollTo = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
  window.history.pushState({}, "", "/");
  window.scrollTo = scrollTo as unknown as typeof window.scrollTo;
  vi.mocked(api.listCampaigns).mockResolvedValue({
    campaigns: [
      campaignSummary,
      {
        ...campaignSummary,
        id: "00000000-0000-4000-8000-000000000010",
        slug: "second",
        name: "Second Crown",
      },
    ],
  });
  vi.mocked(api.createSession).mockResolvedValue(undefined);
  vi.mocked(api.getCampaignMeta).mockResolvedValue(campaignShell);
  vi.mocked(api.getCampaignOverview).mockResolvedValue(campaignOverview);
  vi.mocked(api.listCharacters).mockResolvedValue({ items: [characterSummary], nextCursor: null });
  vi.mocked(api.getCharacter).mockResolvedValue({ character: characterDetail });
  vi.mocked(api.listItems).mockResolvedValue({ items: [item], nextCursor: null });
  vi.mocked(api.listSkills).mockResolvedValue({ items: [skill], nextCursor: null });
  vi.mocked(api.listFactions).mockResolvedValue({ items: [factionSummary], nextCursor: null });
  vi.mocked(api.getFaction).mockResolvedValue({ faction: factionDetail, events: [event] });
  vi.mocked(api.listEvents).mockResolvedValue({ items: [event], nextCursor: null });
  vi.mocked(api.getWorld).mockResolvedValue({ sections: [worldSection] });
  vi.mocked(api.updateTheme).mockResolvedValue({ campaign: campaignOverview.campaign });
});

afterEach(() => {
  window.history.pushState({}, "", "/");
  localStorage.clear();
});

describe("App shell", () => {
  it("shows a loading state while checking the session and removes legacy script-readable tokens", async () => {
    localStorage.setItem("roleplay.apiToken", "legacy-secret");
    let resolveSession: ((value: Awaited<ReturnType<typeof api.getSession>>) => void) | undefined;
    vi.mocked(api.getSession).mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveSession = resolve;
        }),
    );

    render(<App />);
    expect(screen.getByRole("status", { name: "Loading…" })).toHaveAttribute("aria-busy", "true");
    expect(localStorage.getItem("roleplay.apiToken")).toBeNull();

    await act(async () => {
      resolveSession?.({ tokenRequired: false, authenticated: true });
    });
    expect(await screen.findByRole("heading", { name: "Demo Crown" })).toBeInTheDocument();
    expect(scrollTo).toHaveBeenCalled();
  });

  it("renders the unlock screen when a token is required and no session exists", async () => {
    vi.mocked(api.getSession).mockResolvedValue({ tokenRequired: true, authenticated: false });
    render(<App />);
    expect(
      await screen.findByRole("heading", { level: 1, name: "Unlock the codex" }),
    ).toBeInTheDocument();
    await waitFor(() => expect(screen.getByLabelText("Token")).toHaveFocus());
  });

  it("does not trap the user on the unlock screen when session discovery fails", async () => {
    vi.mocked(api.getSession).mockRejectedValue(new Error("network unavailable"));
    render(<App />);
    expect(await screen.findByRole("heading", { name: "Demo Crown" })).toBeInTheDocument();
  });

  it("locks the application when an API request reports an expired session", async () => {
    vi.mocked(api.getSession).mockResolvedValue({ tokenRequired: false, authenticated: true });
    render(<App />);
    expect(await screen.findByRole("heading", { name: "Demo Crown" })).toBeInTheDocument();

    act(() => {
      window.dispatchEvent(new CustomEvent("roleplay:unauthorized"));
    });

    expect(
      await screen.findByRole("heading", { level: 1, name: "Unlock the codex" }),
    ).toBeInTheDocument();
  });

  it("renders the not-found route for an unknown path", async () => {
    vi.mocked(api.getSession).mockResolvedValue({ tokenRequired: false, authenticated: true });
    window.history.pushState({}, "", "/this/route/does/not/exist");
    render(<App />);
    expect(
      await screen.findByRole("heading", { level: 1, name: "Lost in the dark" }),
    ).toBeInTheDocument();
  });

  it("loads every campaign route through the lazy router", async () => {
    vi.mocked(api.getSession).mockResolvedValue({ tokenRequired: false, authenticated: true });
    const routes = [
      "/c/demo",
      "/c/demo/characters",
      "/c/demo/characters/00000000-0000-4000-8000-000000000002",
      "/c/demo/items",
      "/c/demo/skills",
      "/c/demo/factions",
      "/c/demo/factions/00000000-0000-4000-8000-000000000008",
      "/c/demo/timeline",
      "/c/demo/world",
      "/c/demo/chat",
      "/c/demo/settings",
      "/c/demo/does-not-exist",
    ];
    for (const route of routes) {
      window.history.pushState({}, "", route);
      const view = render(<App />);
      await waitFor(() => expect(screen.getByRole("heading", { level: 1 })).toBeInTheDocument());
      view.unmount();
    }
  });

  it("continues without storage when removeItem is blocked", async () => {
    const removeItem = vi.spyOn(Storage.prototype, "removeItem").mockImplementation(() => {
      throw new Error("storage disabled");
    });
    vi.mocked(api.getSession).mockResolvedValue({ tokenRequired: false, authenticated: true });
    render(<App />);
    expect(await screen.findByRole("heading", { name: "Demo Crown" })).toBeInTheDocument();
    removeItem.mockRestore();
  });

  it("ignores late session resolutions and rejections after unmount", async () => {
    let resolveSession: ((value: Awaited<ReturnType<typeof api.getSession>>) => void) | undefined;
    vi.mocked(api.getSession).mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveSession = resolve;
        }),
    );
    const resolved = render(<App />);
    resolved.unmount();
    await act(async () => {
      resolveSession?.({ tokenRequired: false, authenticated: true });
    });

    let rejectSession: ((error: Error) => void) | undefined;
    vi.mocked(api.getSession).mockImplementation(
      () =>
        new Promise((_resolve, reject) => {
          rejectSession = reject;
        }),
    );
    const rejected = render(<App />);
    rejected.unmount();
    await act(async () => {
      rejectSession?.(new Error("late failure"));
    });
  });

  it("reloads after unlocking through the token gate", async () => {
    vi.mocked(api.getSession).mockResolvedValue({ tokenRequired: true, authenticated: false });
    render(<App />);
    expect(
      await screen.findByRole("heading", { level: 1, name: "Unlock the codex" }),
    ).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Token"), { target: { value: "secret" } });
    fireEvent.click(screen.getByRole("button", { name: "Unlock" }));
    await waitFor(() => expect(api.createSession).toHaveBeenCalledWith("secret"));
    await act(async () => {
      await Promise.resolve();
    });
  });
});
