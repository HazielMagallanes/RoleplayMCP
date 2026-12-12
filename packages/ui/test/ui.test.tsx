import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import type { CharacterStat, CharacterSummary } from "@roleplay/contracts";
import en from "../src/i18n/en.json";
import es from "../src/i18n/es.json";
import "../src/i18n";
import { StatBar } from "../src/components/Bars";
import { CharacterCard } from "../src/components/cards/CharacterCard";
import { ImageCredit } from "../src/components/ImageCredit";
import { TruncatedNotice } from "../src/components/TruncatedNotice";
import {
  formatDate,
  formatWorldDate,
  imageSrcSet,
  imageThumbSrcSet,
  rarityClasses,
  relationshipTone,
  statusDot,
} from "../src/lib/format";

function flatten(value: unknown, prefix = ""): string[] {
  if (typeof value !== "object" || value === null) return [prefix];
  return Object.entries(value).flatMap(([key, child]) =>
    flatten(child, prefix ? `${prefix}.${key}` : key),
  );
}

const character: CharacterSummary = {
  id: "01a25383-24aa-7898-a431-fd4c9f2efc85",
  campaignId: "01a25383-24aa-7898-a431-fd4c9f2efc86",
  name: "Mira Voss",
  role: "npc",
  status: "alive",
  summary: "One-eyed smuggler captain.",
  aliases: [],
  tags: ["smuggler"],
  importance: 4,
  imageUrl: null,
  placeholder: "npc_mystery",
  relationship: { kind: "informant", affinity: 25, trust: 40, notes: null },
  updatedAt: new Date().toISOString(),
};

describe("i18n", () => {
  it("has matching English and Spanish key trees", () => {
    expect(flatten(es).sort()).toEqual(flatten(en).sort());
  });
});

describe("format helpers", () => {
  it("formats world dates and relationship tones", () => {
    expect(formatWorldDate(342, "12th of Frostfall", "night", "Undated")).toBe(
      "12th of Frostfall · Year 342 · night",
    );
    expect(relationshipTone(-60)).toBe("hostile");
    expect(relationshipTone(0)).toBe("neutral");
    expect(relationshipTone(70)).toBe("trusted");
  });

  it("handles media sources, rarity, status and invalid dates", () => {
    expect(imageSrcSet("/media/abc/card")).toBe("/media/abc/card 1x, /media/abc/full 2x");
    expect(imageSrcSet("/media/abc/full")).toBeUndefined();
    expect(imageSrcSet(null)).toBeUndefined();
    expect(imageThumbSrcSet("/media/abc/card")).toBe("/media/abc/thumb 1x, /media/abc/card 2x");
    expect(imageThumbSrcSet(null)).toBeUndefined();
    expect(rarityClasses("legendary")).toContain("amber");
    expect(rarityClasses("unknown")).toContain("stone");
    expect(statusDot("dead")).toBe("bg-red-400");
    expect(statusDot("former")).toBe("bg-stone-400");
    expect(formatDate(null, "en")).toBe("—");
    expect(formatDate("not-a-date", "en")).toBe("—");
  });
});

describe("attribution and truncation notices", () => {
  it("renders credit and a safe source link", () => {
    render(
      <ImageCredit
        attribution={{
          origin: "agent_search",
          sourceUrl: "https://example.com/art",
          sourcePage: null,
          credit: "Example Artist",
        }}
      />,
    );
    expect(screen.getByText("Example Artist")).toBeInTheDocument();
    expect(screen.getByRole("link")).toHaveAttribute("href", "https://example.com/art");
    expect(screen.getByRole("link")).toHaveAttribute("rel", "noopener noreferrer");
  });

  it("renders a shortened-collection notice", () => {
    render(<TruncatedNotice collections={["sections", "playerCharacters"]} />);
    expect(screen.getByRole("status")).toHaveTextContent(
      "Some collections were shortened: sections, player characters.",
    );
  });
});

describe("StatBar", () => {
  it("uses the configured minimum for negative stat ranges", () => {
    const stat: CharacterStat = {
      key: "temperature",
      name: "Temperature",
      value: 0,
      minValue: -100,
      maxValue: 100,
      category: null,
      description: null,
      sortOrder: 0,
    };
    render(<StatBar stat={stat} />);
    const bar = screen.getByRole("progressbar", { name: "Temperature" });
    expect(bar).toHaveAttribute("aria-valuemin", "-100");
    expect(bar).toHaveAttribute("aria-valuemax", "100");
    expect(bar).toHaveAttribute("aria-valuenow", "0");
    expect(bar).toHaveStyle({ width: "50%" });
  });
});

describe("CharacterCard", () => {
  it("renders the card, placeholder and relationship chip", () => {
    render(
      <MemoryRouter>
        <CharacterCard character={character} campaign="test-campaign" />
      </MemoryRouter>,
    );
    expect(screen.getByRole("heading", { name: "Mira Voss" })).toBeInTheDocument();
    expect(screen.getByText("One-eyed smuggler captain.")).toBeInTheDocument();
    expect(screen.getByText("Warm")).toBeInTheDocument();
    expect(screen.getByRole("img", { name: "Portrait of Mira Voss" })).toBeInTheDocument();
    expect(screen.getByRole("link")).toHaveAttribute(
      "href",
      "/c/test-campaign/characters/01a25383-24aa-7898-a431-fd4c9f2efc85",
    );
  });
});
