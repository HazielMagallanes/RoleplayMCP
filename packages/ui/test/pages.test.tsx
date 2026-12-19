import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { Route, Routes } from "react-router-dom";
import "../src/i18n";
import { CharacterDetailPage } from "../src/pages/CharacterDetailPage";
import { CharactersPage } from "../src/pages/CharactersPage";
import { FactionDetailPage } from "../src/pages/FactionDetailPage";
import { FactionsPage } from "../src/pages/FactionsPage";
import { HomePage } from "../src/pages/HomePage";
import { ItemsPage } from "../src/pages/ItemsPage";
import { NotFoundPage } from "../src/pages/NotFoundPage";
import { OverviewPage } from "../src/pages/OverviewPage";
import { SettingsPage } from "../src/pages/SettingsPage";
import { SkillsPage } from "../src/pages/SkillsPage";
import { TimelinePage } from "../src/pages/TimelinePage";
import { WorldPage } from "../src/pages/WorldPage";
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
import { renderWithProviders } from "./helpers";

vi.mock("@/lib/api", () => ({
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
  updateSettings: vi.fn(),
  createSession: vi.fn(),
  clearSession: vi.fn(),
  uploadImage: vi.fn(),
  removeImage: vi.fn(),
}));

vi.mock("@/components/CampaignLayout", () => ({
  useCampaign: () => ({ campaign: "demo", detail: campaignShell }),
}));

beforeEach(() => {
  vi.clearAllMocks();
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

function detailRoute(page: ReactNode, path: string, route: string) {
  return renderWithProviders(
    <Routes>
      <Route path={path} element={page} />
    </Routes>,
    { route },
  );
}

describe("campaign pages", () => {
  it("lists campaigns on the home page", async () => {
    renderWithProviders(<HomePage />);
    expect(await screen.findByRole("heading", { name: "Demo Crown" })).toBeInTheDocument();
    expect(await screen.findByRole("heading", { name: "Second Crown" })).toBeInTheDocument();
    expect(screen.getByRole("main")).toHaveAttribute("tabindex", "-1");
  });

  it("renders the overview read model", async () => {
    renderWithProviders(<OverviewPage />);
    expect(
      await screen.findByRole("heading", { level: 1, name: "Demo Crown" }),
    ).toBeInTheDocument();
    expect(await screen.findByRole("heading", { name: "Kael" })).toBeInTheDocument();
    expect(screen.getByText(/some collections were shortened/i)).toBeInTheDocument();
  });

  it("renders the character list", async () => {
    renderWithProviders(<CharactersPage />);
    expect(
      await screen.findByRole("heading", { level: 1, name: "Characters" }),
    ).toBeInTheDocument();
    expect(await screen.findByRole("heading", { name: "Kael" })).toBeInTheDocument();
    expect(api.listCharacters).toHaveBeenCalledWith("demo", expect.objectContaining({ limit: 50 }));
  });

  it("renders a character sheet with its child collections", async () => {
    detailRoute(
      <CharacterDetailPage />,
      "/c/:campaign/characters/:character",
      "/c/demo/characters/00000000-0000-4000-8000-000000000002",
    );
    expect(await screen.findByRole("heading", { level: 1, name: "Kael" })).toBeInTheDocument();
    expect(await screen.findByRole("progressbar", { name: "Health" })).toBeInTheDocument();
    expect(await screen.findByText(/Guild token/)).toBeInTheDocument();
    expect(await screen.findByText(/Shadowstep/)).toBeInTheDocument();
    expect(await screen.findByText("Mira Voss")).toBeInTheDocument();
  });

  it("renders the faction list", async () => {
    renderWithProviders(<FactionsPage />);
    expect(await screen.findByRole("heading", { level: 1, name: "Factions" })).toBeInTheDocument();
    expect(await screen.findByRole("heading", { name: "Harbor Guild" })).toBeInTheDocument();
  });

  it("renders a faction sheet", async () => {
    detailRoute(
      <FactionDetailPage />,
      "/c/:campaign/factions/:faction",
      "/c/demo/factions/00000000-0000-4000-8000-000000000008",
    );
    expect(
      await screen.findByRole("heading", { level: 1, name: "Harbor Guild" }),
    ).toBeInTheDocument();
    expect((await screen.findAllByText("Mira Voss")).length).toBeGreaterThan(0);
    expect(await screen.findByText("The Salt House")).toBeInTheDocument();
  });

  it("renders the item catalog", async () => {
    renderWithProviders(<ItemsPage />);
    expect(await screen.findByRole("heading", { level: 1, name: "Items" })).toBeInTheDocument();
    expect(await screen.findByRole("heading", { name: "Guild token" })).toBeInTheDocument();
  });

  it("renders the skill catalog", async () => {
    renderWithProviders(<SkillsPage />);
    expect(await screen.findByRole("heading", { level: 1, name: "Skills" })).toBeInTheDocument();
    expect(await screen.findByRole("heading", { name: "Shadowstep" })).toBeInTheDocument();
  });

  it("renders the timeline", async () => {
    renderWithProviders(<TimelinePage />);
    expect(await screen.findByRole("heading", { level: 1, name: "Timeline" })).toBeInTheDocument();
    expect(await screen.findByText("A favor at the docks")).toBeInTheDocument();
  });

  it("renders world sections", async () => {
    renderWithProviders(<WorldPage />);
    expect(await screen.findByRole("heading", { level: 1, name: "World" })).toBeInTheDocument();
    expect(await screen.findByText("Current situation")).toBeInTheDocument();
  });

  it("renders settings and saves a palette", async () => {
    renderWithProviders(<SettingsPage />);
    expect(await screen.findByRole("heading", { level: 1, name: "Settings" })).toBeInTheDocument();
    screen.getByRole("button", { name: "Save palette" }).click();
    await waitFor(() => expect(api.updateTheme).toHaveBeenCalled());
    expect(api.updateTheme).toHaveBeenCalledWith("demo", expect.any(Object));
  });

  it("renders the not-found page", () => {
    renderWithProviders(<NotFoundPage />);
    expect(screen.getByRole("heading", { name: "Lost in the dark" })).toBeInTheDocument();
  });
});
