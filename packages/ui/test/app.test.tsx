import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, screen } from "@testing-library/react";
import { App } from "../src/App";
import "../src/i18n";
import * as api from "@/lib/api";
import { campaignSummary } from "./fixtures";

vi.mock("@/lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof api>();
  return {
    ...actual,
    getSession: vi.fn(),
    listCampaigns: vi.fn(),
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
    expect(screen.getByLabelText("Token")).toHaveFocus();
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

  it("continues without storage when removeItem is blocked", async () => {
    const removeItem = vi.spyOn(Storage.prototype, "removeItem").mockImplementation(() => {
      throw new Error("storage disabled");
    });
    vi.mocked(api.getSession).mockResolvedValue({ tokenRequired: false, authenticated: true });
    render(<App />);
    expect(await screen.findByRole("heading", { name: "Demo Crown" })).toBeInTheDocument();
    removeItem.mockRestore();
  });
});
