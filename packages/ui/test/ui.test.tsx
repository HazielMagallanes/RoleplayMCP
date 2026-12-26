import { describe, expect, it } from "vitest";
import { DEFAULT_THEME, THEME_PRESETS } from "@roleplay/contracts";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import type { CharacterStat, CharacterSummary } from "@roleplay/contracts";
import en from "../src/i18n/en.json";
import es from "../src/i18n/es.json";
import "../src/i18n";
import { MasteryBar, StatBar } from "../src/components/Bars";
import { CharacterCard } from "../src/components/cards/CharacterCard";
import { resolvePreset, themeStyle } from "../src/lib/theme";
import { ImageCredit } from "../src/components/ImageCredit";
import { TruncatedNotice } from "../src/components/TruncatedNotice";
import {
  cn,
  formatDate,
  formatWorldDate,
  imageSrcSet,
  imageThumbSrcSet,
  rarityClasses,
  relationshipColor,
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
    expect(imageThumbSrcSet("/media/abc/full")).toBeUndefined();
    expect(imageThumbSrcSet(null)).toBeUndefined();
    (globalThis as { __ROLEPLAY_DESKTOP__?: { apiBaseUrl: string } }).__ROLEPLAY_DESKTOP__ = {
      apiBaseUrl: "http://127.0.0.1:51234",
    };
    expect(imageSrcSet("/media/abc/card")).toBe(
      "http://127.0.0.1:51234/media/abc/card 1x, http://127.0.0.1:51234/media/abc/full 2x",
    );
    expect(imageThumbSrcSet("/media/abc/card")).toBe(
      "http://127.0.0.1:51234/media/abc/thumb 1x, http://127.0.0.1:51234/media/abc/card 2x",
    );
    delete (globalThis as { __ROLEPLAY_DESKTOP__?: unknown }).__ROLEPLAY_DESKTOP__;
    expect(rarityClasses("legendary")).toContain("amber");
    expect(rarityClasses("unknown")).toContain("stone");
    expect(statusDot("dead")).toBe("bg-red-400");
    expect(statusDot("former")).toBe("bg-stone-400");
    expect(formatDate(null, "en")).toBe("—");
    expect(formatDate("not-a-date", "en")).toBe("—");
  });
});

describe("theme helpers", () => {
  it("maps texture opacity, resolves presets and falls back to the default", () => {
    const opacity = (texture: (typeof DEFAULT_THEME)["texture"]) =>
      (themeStyle({ ...DEFAULT_THEME, texture }) as Record<string, string>)["--texture-opacity"];
    expect(opacity("none")).toBe("0");
    expect(opacity("parchment")).toBe("0.06");
    expect(opacity("noise")).toBe("0.035");
    expect(resolvePreset("ember")).toEqual(THEME_PRESETS.ember);
    expect(resolvePreset("missing")).toEqual(DEFAULT_THEME);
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
      value: "0",
      minValue: "-100",
      maxValue: "100",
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

  it("computes progress with bigint precision for values beyond JavaScript safe integers", () => {
    render(
      <StatBar
        stat={{
          key: "cosmic",
          name: "Cosmic",
          value: "9007199254740993",
          minValue: "0",
          maxValue: "18014398509481986",
          category: null,
          description: null,
          sortOrder: 0,
        }}
      />,
    );
    const bar = screen.getByRole("progressbar", { name: "Cosmic" });
    expect(bar).toHaveAttribute("aria-valuetext", "9007199254740993 / 18014398509481986");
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

describe("display formatting branches", () => {
  it("maps every relationship tone/color and rarity/status bucket", () => {
    expect(relationshipTone(null)).toBe("neutral");
    expect(relationshipTone(-40)).toBe("hostile");
    expect(relationshipTone(-39)).toBe("cold");
    expect(relationshipTone(-10)).toBe("neutral");
    expect(relationshipTone(11)).toBe("warm");
    expect(relationshipTone(41)).toBe("trusted");
    for (const affinity of [null, -50, -20, 0, 30, 60]) {
      expect(relationshipColor(affinity)).toContain("border-");
    }
    expect(relationshipColor(-50)).toContain("red");
    expect(relationshipColor(-20)).toContain("orange");
    expect(relationshipColor(0)).toContain("stone");
    expect(relationshipColor(30)).toContain("emerald");
    expect(relationshipColor(60)).toContain("sky");
    for (const [rarity, color] of [
      ["uncommon", "emerald"],
      ["rare", "sky"],
      ["epic", "violet"],
      ["legendary", "amber"],
      ["unique", "rose"],
      ["common", "stone"],
    ] as const) {
      expect(rarityClasses(rarity.toUpperCase())).toContain(color);
    }
    for (const [status, color] of [
      ["alive", "emerald"],
      ["active", "emerald"],
      ["dead", "red"],
      ["destroyed", "red"],
      ["missing", "amber"],
      ["hidden", "amber"],
      ["former", "stone"],
      ["disbanded", "stone"],
      ["unknown", "sky"],
    ] as const) {
      expect(statusDot(status)).toContain(color);
    }
    expect(cn("px-2", { hidden: false, block: true }, "px-4")).toBe("block px-4");
  });

  it("formats undated/years/times and renders stat bars with and without maxima", () => {
    expect(formatWorldDate(null, null, null, "Undated")).toBe("Undated");
    expect(formatWorldDate(7, "Frost", "night", "Undated", "Year")).toBe("Frost · Year 7 · night");
    const { rerender } = render(
      <StatBar
        stat={{
          key: "hp",
          name: "Health",
          value: "30",
          maxValue: "20",
          minValue: "0",
          category: null,
          description: null,
          sortOrder: 0,
        }}
      />,
    );
    expect(screen.getByRole("progressbar")).toHaveStyle({ width: "100%" });
    rerender(
      <StatBar
        stat={{
          key: "open",
          name: "Open",
          value: "5",
          maxValue: null,
          minValue: "0",
          category: null,
          description: null,
          sortOrder: 0,
        }}
      />,
    );
    expect(screen.queryByRole("progressbar")).not.toBeInTheDocument();
    rerender(
      <StatBar
        stat={{
          key: "huge",
          name: "Huge",
          value: "1000001",
          maxValue: "2000002",
          minValue: "0",
          category: null,
          description: null,
          sortOrder: 0,
        }}
      />,
    );
    expect(screen.getByRole("progressbar", { name: "Huge" })).toHaveStyle({ width: "50%" });
    expect(screen.getByRole("progressbar", { name: "Huge" })).toHaveAttribute(
      "aria-valuetext",
      "1000001 / 2000002",
    );
    rerender(
      <StatBar
        stat={{
          key: "below",
          name: "Below",
          value: "-1",
          maxValue: "10",
          minValue: "0",
          category: null,
          description: null,
          sortOrder: 0,
        }}
      />,
    );
    expect(screen.getByRole("progressbar", { name: "Below" })).toHaveStyle({ width: "0%" });
    rerender(
      <StatBar
        stat={{
          key: "flat",
          name: "Flat",
          value: "5",
          maxValue: "5",
          minValue: "5",
          category: null,
          description: null,
          sortOrder: 0,
        }}
      />,
    );
    expect(screen.queryByRole("progressbar")).not.toBeInTheDocument();
    rerender(<MasteryBar name="Stealth" mastery={42} rank="Adept" />);
    expect(screen.getByRole("progressbar", { name: "Stealth" })).toBeInTheDocument();
    rerender(<MasteryBar name="Stealth" mastery={42} />);
    expect(screen.getByText("42/100")).toBeInTheDocument();
  });
});
