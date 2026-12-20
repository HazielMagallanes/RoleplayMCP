import { beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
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
  npcSummary,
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

describe("catalog filters, pagination and states", () => {
  it("sends character role, status and debounced search filters", async () => {
    renderWithProviders(<CharactersPage />);
    expect(await screen.findByRole("heading", { name: "Kael" })).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Role"), { target: { value: "npc" } });
    fireEvent.change(screen.getByLabelText("Status"), { target: { value: "missing" } });
    await waitFor(() =>
      expect(api.listCharacters).toHaveBeenCalledWith(
        "demo",
        expect.objectContaining({ role: "npc", status: "missing", limit: 50 }),
      ),
    );

    fireEvent.change(screen.getByPlaceholderText("Search by name or summary…"), {
      target: { value: "mira" },
    });
    await waitFor(
      () =>
        expect(api.listCharacters).toHaveBeenCalledWith(
          "demo",
          expect.objectContaining({ q: "mira", role: "npc", status: "missing" }),
        ),
      { timeout: 1_500 },
    );
  });

  it("loads the next character page with the cursor and hides the button on the last page", async () => {
    vi.mocked(api.listCharacters)
      .mockResolvedValueOnce({ items: [characterSummary], nextCursor: "next-characters" })
      .mockResolvedValueOnce({ items: [npcSummary], nextCursor: null });
    renderWithProviders(<CharactersPage />);
    expect(await screen.findByRole("heading", { name: "Kael" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Show more" }));
    expect(await screen.findByRole("heading", { name: "Mira Voss" })).toBeInTheDocument();
    expect(api.listCharacters).toHaveBeenLastCalledWith(
      "demo",
      expect.objectContaining({ limit: 50, cursor: "next-characters" }),
    );
    expect(screen.queryByRole("button", { name: "Show more" })).not.toBeInTheDocument();
  });

  it("shows an empty character state and recovers from an error with retry", async () => {
    vi.mocked(api.listCharacters)
      .mockRejectedValueOnce(new Error("Characters unavailable."))
      .mockResolvedValueOnce({ items: [characterSummary], nextCursor: null });
    renderWithProviders(<CharactersPage />);
    expect(await screen.findByText("Characters unavailable.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByRole("heading", { name: "Kael" })).toBeInTheDocument();

    vi.mocked(api.listCharacters).mockResolvedValue({ items: [], nextCursor: null });
    cleanup();
    renderWithProviders(<CharactersPage />);
    expect(await screen.findByText("Nothing matches these filters.")).toBeInTheDocument();
  });

  it("filters and paginates items with type, rarity and search values", async () => {
    vi.mocked(api.listItems)
      .mockResolvedValueOnce({
        items: [item],
        nextCursor: "next-items",
      })
      .mockResolvedValueOnce({
        items: [{ ...item, id: "00000000-0000-4000-8000-000000000006", name: "Rope" }],
        nextCursor: null,
      });
    renderWithProviders(<ItemsPage />);
    expect(await screen.findByRole("heading", { name: "Guild token" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Show more" }));
    expect(await screen.findByRole("heading", { name: "Rope" })).toBeInTheDocument();
    expect(api.listItems).toHaveBeenLastCalledWith(
      "demo",
      expect.objectContaining({ cursor: "next-items", limit: 50 }),
    );

    fireEvent.change(screen.getByLabelText("Rarity"), { target: { value: "rare" } });
    fireEvent.change(screen.getByLabelText("Type"), { target: { value: "weapon" } });
    await waitFor(
      () =>
        expect(api.listItems).toHaveBeenCalledWith(
          "demo",
          expect.objectContaining({ rarity: "rare" }),
        ),
      { timeout: 1_500 },
    );
    await waitFor(
      () =>
        expect(api.listItems).toHaveBeenLastCalledWith(
          "demo",
          expect.objectContaining({ rarity: "rare", type: "weapon" }),
        ),
      { timeout: 1_500 },
    );
  });

  it("filters the timeline, toggles turns, loads more pages and groups undated events", async () => {
    vi.mocked(api.listEvents)
      .mockResolvedValueOnce({
        items: [event],
        nextCursor: "next-events",
        truncated: ["eventDetails"],
      })
      .mockResolvedValueOnce({
        items: [
          {
            ...event,
            id: "00000000-0000-4000-8000-000000000020",
            title: "Undated scene",
            worldYear: null,
            worldDateLabel: null,
          },
        ],
        nextCursor: null,
      });
    renderWithProviders(<TimelinePage />);
    expect(await screen.findByText("A favor at the docks")).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent(/event details/i);
    expect(screen.getByRole("heading", { name: /Year 342/ })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Load more" }));
    expect(await screen.findByText("Undated scene")).toBeInTheDocument();
    expect(screen.getAllByRole("heading", { level: 2, name: /Undated/ }).length).toBeGreaterThan(0);
    expect(api.listEvents).toHaveBeenLastCalledWith(
      "demo",
      expect.objectContaining({ includeTurns: false, limit: 50, cursor: "next-events" }),
    );
    expect(screen.queryByRole("button", { name: "Load more" })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("checkbox", { name: "Show turn log" }));
    await waitFor(() =>
      expect(api.listEvents).toHaveBeenCalledWith(
        "demo",
        expect.objectContaining({ includeTurns: true, limit: 50 }),
      ),
    );
    fireEvent.change(screen.getByLabelText("Kind"), { target: { value: "milestone" } });
    await waitFor(() =>
      expect(api.listEvents).toHaveBeenCalledWith(
        "demo",
        expect.objectContaining({ includeTurns: true, kind: "milestone" }),
      ),
    );
  });

  it("paginates skills and covers empty and error-retry states", async () => {
    vi.mocked(api.listSkills)
      .mockResolvedValueOnce({ items: [skill], nextCursor: "next-skills" })
      .mockResolvedValueOnce({
        items: [
          {
            ...skill,
            id: "00000000-0000-4000-8000-000000000021",
            name: "Arcana",
          },
        ],
        nextCursor: null,
      });
    const first = renderWithProviders(<SkillsPage />);
    expect(await screen.findByRole("heading", { name: "Shadowstep" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Show more" }));
    expect(await screen.findByRole("heading", { name: "Arcana" })).toBeInTheDocument();
    expect(api.listSkills).toHaveBeenLastCalledWith("demo", { limit: 50, cursor: "next-skills" });
    expect(screen.queryByRole("button", { name: "Show more" })).not.toBeInTheDocument();
    first.unmount();

    vi.mocked(api.listSkills).mockRejectedValueOnce(new Error("Skills unavailable."));
    vi.mocked(api.listSkills).mockResolvedValueOnce({ items: [], nextCursor: null });
    renderWithProviders(<SkillsPage />);
    expect(await screen.findByText("Skills unavailable.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("No skills recorded yet.")).toBeInTheDocument();
  });

  it("recovers the world page from an error and displays truncation and empty states", async () => {
    vi.mocked(api.getWorld)
      .mockRejectedValueOnce(new Error("World unavailable."))
      .mockResolvedValueOnce({ sections: [worldSection], truncated: ["worldSectionContent"] });
    const first = renderWithProviders(<WorldPage />);
    expect(await screen.findByText("World unavailable.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("Current situation")).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent(/world section text/i);
    first.unmount();

    vi.mocked(api.getWorld).mockResolvedValue({ sections: [], truncated: [] });
    renderWithProviders(<WorldPage />);
    expect(await screen.findByText("No world sections have been written yet.")).toBeInTheDocument();
  });

  it("redirects a single-campaign codex and covers home empty and error-retry states", async () => {
    vi.mocked(api.listCampaigns).mockResolvedValueOnce({ campaigns: [campaignSummary] });
    const single = renderWithProviders(
      <Routes>
        <Route path="/" element={<HomePage />} />
        <Route path="/c/:campaign" element={<h1>Campaign route</h1>} />
      </Routes>,
    );
    expect(await screen.findByRole("heading", { name: "Campaign route" })).toBeInTheDocument();
    single.unmount();

    vi.mocked(api.listCampaigns).mockResolvedValueOnce({ campaigns: [] });
    const empty = renderWithProviders(<HomePage />);
    expect(await screen.findByText("No campaigns yet")).toBeInTheDocument();
    empty.unmount();

    vi.mocked(api.listCampaigns)
      .mockRejectedValueOnce(new Error("Campaigns unavailable."))
      .mockResolvedValueOnce({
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
    renderWithProviders(<HomePage />);
    expect(await screen.findByText("Campaigns unavailable.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByRole("heading", { name: "Demo Crown" })).toBeInTheDocument();
  });

  it("recovers overview, character and faction pages from fetch errors", async () => {
    vi.mocked(api.getCampaignOverview)
      .mockRejectedValueOnce(new Error("Overview unavailable."))
      .mockResolvedValueOnce(campaignOverview);
    const overview = renderWithProviders(<OverviewPage />);
    expect(await screen.findByText("Overview unavailable.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(
      await screen.findByRole("heading", { level: 1, name: "Demo Crown" }),
    ).toBeInTheDocument();
    overview.unmount();

    vi.mocked(api.getCharacter)
      .mockRejectedValueOnce(new Error("Character unavailable."))
      .mockResolvedValueOnce({ character: characterDetail });
    const character = renderWithProviders(
      <Routes>
        <Route path="/c/:campaign/characters/:character" element={<CharacterDetailPage />} />
      </Routes>,
      { route: "/c/demo/characters/00000000-0000-4000-8000-000000000002" },
    );
    expect(await screen.findByText("Character unavailable.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByRole("heading", { level: 1, name: "Kael" })).toBeInTheDocument();
    character.unmount();

    vi.mocked(api.getFaction)
      .mockRejectedValueOnce(new Error("Faction unavailable."))
      .mockResolvedValueOnce({ faction: factionDetail, events: [event] });
    renderWithProviders(
      <Routes>
        <Route path="/c/:campaign/factions/:faction" element={<FactionDetailPage />} />
      </Routes>,
      { route: "/c/demo/factions/00000000-0000-4000-8000-000000000008" },
    );
    expect(await screen.findByText("Faction unavailable.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(
      await screen.findByRole("heading", { level: 1, name: "Harbor Guild" }),
    ).toBeInTheDocument();
  });

  it("filters factions and shows an empty state when none match", async () => {
    vi.mocked(api.listFactions)
      .mockResolvedValueOnce({ items: [factionSummary], nextCursor: null })
      .mockResolvedValueOnce({ items: [], nextCursor: null });
    renderWithProviders(<FactionsPage />);
    expect(await screen.findByRole("heading", { name: "Harbor Guild" })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Status"), { target: { value: "hidden" } });
    await waitFor(() =>
      expect(api.listFactions).toHaveBeenCalledWith(
        "demo",
        expect.objectContaining({ status: "hidden" }),
      ),
    );
    expect(await screen.findByText("No factions recorded yet.")).toBeInTheDocument();
  });
});
