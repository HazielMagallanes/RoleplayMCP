import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { Route, Routes } from "react-router-dom";
import "../src/i18n";
import { CampaignLayout } from "../src/components/CampaignLayout";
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
});
