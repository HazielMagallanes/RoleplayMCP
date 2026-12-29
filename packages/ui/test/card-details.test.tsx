import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, within } from "@testing-library/react";
import "../src/i18n";
import { ItemCard } from "../src/components/cards/ItemCard";
import { SkillCard } from "../src/components/cards/SkillCard";
import { item, skill } from "./fixtures";
import { renderWithProviders } from "./helpers";

vi.mock("@/lib/api", () => ({
  createSession: vi.fn(),
  uploadImage: vi.fn(),
  removeImage: vi.fn(),
}));

beforeEach(() => {
  vi.clearAllMocks();
});

function openDetails(label: string) {
  const trigger = screen.getByRole("button", { name: label });
  trigger.focus();
  fireEvent.click(trigger);
  return trigger;
}

describe("expandable catalog cards", () => {
  it("opens a full item view and closes it", () => {
    const description = Array(20).fill("A lead coin stamped with the harbor seal.").join(" ");
    const lore = Array(10).fill("Given for a favor that was never repaid.").join(" ");
    renderWithProviders(
      <ItemCard
        item={{
          ...item,
          description,
          lore,
          modifiers: { reputation: 1, weight: "light" },
          holders: [
            { characterId: "c1", characterName: "Kael", quantity: 2, equipped: true },
            { characterId: "c2", characterName: "Mira", quantity: 1, equipped: false },
          ],
        }}
        campaign="demo"
      />,
    );

    const trigger = openDetails("Open details for Guild token");
    const dialog = screen.getByRole("dialog", { name: "Guild token" });
    expect(within(dialog).getByText(description)).toBeInTheDocument();
    expect(within(dialog).getByText("Lore")).toBeInTheDocument();
    expect(within(dialog).getByText(lore)).toBeInTheDocument();
    expect(within(dialog).getByText("Modifiers")).toBeInTheDocument();
    expect(within(dialog).getByText("reputation: 1")).toBeInTheDocument();
    expect(within(dialog).getByText("weight: light")).toBeInTheDocument();
    expect(within(dialog).getByText(/Kael ×2 · Equipped/)).toBeInTheDocument();
    expect(within(dialog).getByText("Mira")).toBeInTheDocument();
    expect(within(dialog).getByText(/Some collections were shortened/)).toBeInTheDocument();

    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
  });

  it("opens sparse item cards without optional sections", () => {
    renderWithProviders(
      <ItemCard
        item={{
          ...item,
          type: null,
          description: null,
          lore: null,
          modifiers: {},
          holders: [],
          truncated: undefined,
          imageAttribution: null,
        }}
        campaign="demo"
      />,
    );

    openDetails("Open details for Guild token");
    const dialog = screen.getByRole("dialog", { name: "Guild token" });
    expect(within(dialog).getByText("Unheld")).toBeInTheDocument();
    expect(within(dialog).queryByText("Lore")).not.toBeInTheDocument();
    expect(within(dialog).queryByText("Modifiers")).not.toBeInTheDocument();
  });

  it("opens a full skill view and closes it from the dialog button", () => {
    const description = Array(20).fill("Move unseen between the crowded docks.").join(" ");
    renderWithProviders(
      <SkillCard
        skill={{
          ...skill,
          description,
          holders: [{ characterId: "c1", characterName: "Kael", mastery: 42, rank: "Adept" }],
        }}
        campaign="demo"
      />,
    );

    const trigger = openDetails("Open details for Shadowstep");
    const dialog = screen.getByRole("dialog", { name: "Shadowstep" });
    expect(within(dialog).getByText("Stealth")).toBeInTheDocument();
    expect(within(dialog).getByText(description)).toBeInTheDocument();
    expect(within(dialog).getByText(/Kael/)).toBeInTheDocument();
    expect(within(dialog).getByText(/Adept/)).toBeInTheDocument();
    expect(within(dialog).getByText(/42\/100/)).toBeInTheDocument();

    fireEvent.click(within(dialog).getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
  });

  it("opens sparse skill cards without a description or holders", () => {
    renderWithProviders(
      <SkillCard
        skill={{
          ...skill,
          category: null,
          description: null,
          holders: [],
          truncated: undefined,
          imageAttribution: null,
        }}
        campaign="demo"
      />,
    );

    openDetails("Open details for Shadowstep");
    const dialog = screen.getByRole("dialog", { name: "Shadowstep" });
    expect(within(dialog).getByText("No one has trained this yet.")).toBeInTheDocument();
    expect(within(dialog).queryByText("Stealth")).not.toBeInTheDocument();
  });
});
