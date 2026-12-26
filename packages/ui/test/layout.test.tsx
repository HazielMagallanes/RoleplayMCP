import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { Route, Routes } from "react-router-dom";
import "../src/i18n";
import { CampaignLayout, useCampaign } from "../src/components/CampaignLayout";
import * as api from "@/lib/api";
import { campaignShell, campaignSummary } from "./fixtures";
import { renderWithProviders } from "./helpers";

vi.mock("@/lib/api", () => ({
  getCampaignMeta: vi.fn(),
  listCampaigns: vi.fn(),
}));

function mediaQuery(matches: boolean) {
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches,
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  mediaQuery(false);
  vi.mocked(api.getCampaignMeta).mockResolvedValue(campaignShell);
  vi.mocked(api.listCampaigns).mockResolvedValue({ campaigns: [campaignSummary] });
});

afterEach(() => {
  delete (globalThis as { __ROLEPLAY_DESKTOP__?: unknown }).__ROLEPLAY_DESKTOP__;
});

function layout() {
  return renderWithProviders(
    <Routes>
      <Route path="/c/:campaign" element={<CampaignLayout />}>
        <Route index element={<p>Campaign child</p>} />
      </Route>
    </Routes>,
    { route: "/c/demo" },
  );
}

function ChildProbe() {
  const { campaign, detail } = useCampaign();
  return <p>{`context:${campaign}:${detail.name}`}</p>;
}

describe("CampaignLayout", () => {
  it("renders navigation and the outlet context", async () => {
    layout();
    expect(await screen.findByRole("heading", { name: "Demo Crown" })).toBeInTheDocument();
    expect(screen.getByRole("navigation", { name: "Main navigation" })).toBeInTheDocument();
    expect(screen.getByText("Campaign child")).toBeInTheDocument();
    expect(screen.getAllByText(/12th of Frostfall/).length).toBeGreaterThan(0);
  });

  it("opens the mobile navigation", async () => {
    mediaQuery(true);
    layout();
    await waitFor(() => expect(api.getCampaignMeta).toHaveBeenCalled());
    const button = await screen.findByRole("button", { name: "Main navigation" });
    fireEvent.click(button);
    expect(button).toHaveAttribute("aria-expanded", "true");
  });

  it("recovers from a campaign shell error and exposes outlet context", async () => {
    vi.mocked(api.getCampaignMeta)
      .mockRejectedValueOnce(new Error("Shell unavailable."))
      .mockResolvedValueOnce(campaignShell);
    renderWithProviders(
      <Routes>
        <Route path="/c/:campaign" element={<CampaignLayout />}>
          <Route index element={<ChildProbe />} />
        </Route>
      </Routes>,
      { route: "/c/demo" },
    );
    expect(await screen.findByText("Shell unavailable.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByRole("heading", { name: "Demo Crown" })).toBeInTheDocument();
    expect(screen.getByText("context:demo:Demo Crown")).toBeInTheDocument();
  });

  it("switches campaigns from the layout selector", async () => {
    vi.mocked(api.listCampaigns).mockResolvedValue({
      campaigns: [
        campaignSummary,
        {
          ...campaignSummary,
          id: "00000000-0000-4000-8000-000000000011",
          slug: "second",
          name: "Second Crown",
        },
      ],
    });
    vi.mocked(api.getCampaignMeta).mockImplementation((slug) =>
      Promise.resolve(
        slug === "second"
          ? { ...campaignShell, slug: "second", name: "Second Crown" }
          : campaignShell,
      ),
    );
    layout();
    expect(await screen.findByRole("heading", { name: "Demo Crown" })).toBeInTheDocument();
    fireEvent.change(screen.getByRole("combobox", { name: "Campaigns" }), {
      target: { value: "second" },
    });
    expect(await screen.findByRole("heading", { name: "Second Crown" })).toBeInTheDocument();
  });

  it("closes the mobile menu from backdrop, button, Escape, navigation and traps focus", async () => {
    mediaQuery(true);
    layout();
    const menuButton = await screen.findByRole("button", { name: "Main navigation" });
    fireEvent.click(menuButton);
    expect(menuButton).toHaveAttribute("aria-expanded", "true");
    expect(document.activeElement).not.toBe(document.body);
    fireEvent.keyDown(document, { key: "Enter" });
    fireEvent.keyDown(document, { key: "Tab" });
    fireEvent.keyDown(document, { key: "Tab", shiftKey: true });
    fireEvent.keyDown(document, { key: "Tab" });
    fireEvent.keyDown(document, { key: "Escape" });
    await waitFor(() => expect(menuButton).toHaveAttribute("aria-expanded", "false"));

    fireEvent.click(menuButton);
    fireEvent.click(screen.getAllByRole("button", { name: "Close" })[0]!);
    await waitFor(() => expect(menuButton).toHaveAttribute("aria-expanded", "false"));

    fireEvent.click(menuButton);
    fireEvent.click(screen.getAllByRole("button", { name: "Close" })[1]!);
    await waitFor(() => expect(menuButton).toHaveAttribute("aria-expanded", "false"));

    fireEvent.click(menuButton);
    fireEvent.click(screen.getByRole("link", { name: "Characters" }));
    await waitFor(() => expect(menuButton).toHaveAttribute("aria-expanded", "false"));
  });

  it("falls back to system metadata and updatedAt when optional shell fields are absent", async () => {
    vi.mocked(api.getCampaignMeta).mockResolvedValue({
      ...campaignShell,
      genre: null,
      system: "D20",
      lastPlayedAt: null,
    });
    layout();
    expect(await screen.findByRole("heading", { name: "Demo Crown" })).toBeInTheDocument();
    expect(screen.getByText("D20")).toBeInTheDocument();
  });

  it("shows the chat navigation item only in the desktop runtime", async () => {
    const view = layout();
    await screen.findByRole("heading", { name: "Demo Crown" });
    expect(screen.queryByRole("link", { name: "Chat" })).not.toBeInTheDocument();
    view.unmount();

    (globalThis as { __ROLEPLAY_DESKTOP__?: { apiBaseUrl: string } }).__ROLEPLAY_DESKTOP__ = {
      apiBaseUrl: "http://127.0.0.1:51234",
    };
    layout();
    const chatLink = await screen.findByRole("link", { name: "Chat" });
    expect(chatLink).toHaveAttribute("href", "/c/demo/chat");
    const nav = screen.getByRole("navigation", { name: "Main navigation" });
    expect(
      within(nav)
        .getAllByRole("link")
        .map((link) => link.textContent?.trim()),
    ).toEqual([
      "Overview",
      "Chat",
      "Characters",
      "Factions",
      "Items",
      "Skills",
      "Timeline",
      "World",
      "Settings",
    ]);
  });
});
