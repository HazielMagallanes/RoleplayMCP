import { describe, expect, it } from "vitest";
import {
  eventRecordInputSchema,
  skillAdjustInputSchema,
  skillAssignInputSchema,
  statsAdjustInputSchema,
  statsSetInputSchema,
  turnCommitInputSchema,
} from "../src/index.js";

describe("turn and event kinds", () => {
  it("keeps curated events out of the hidden turn log", () => {
    expect(() =>
      eventRecordInputSchema.parse({
        kind: "turn",
        title: "Not a turn",
        summary: "Curated events cannot claim the turn kind.",
      }),
    ).toThrow();
    expect(eventRecordInputSchema.parse({ title: "Scene", summary: "A scene" }).kind).toBe("scene");
  });

  it("only lets turn_commit write turn events", () => {
    expect(() =>
      turnCommitInputSchema.parse({
        kind: "scene",
        summary: "Should use event_record",
        changes: [],
      }),
    ).toThrow();
    expect(turnCommitInputSchema.parse({ summary: "A turn" }).kind).toBe("turn");
  });

  it("accepts every turn change operation", () => {
    const changes = [
      { op: "stat", character: "Kael", key: "hp", delta: -1 },
      { op: "inventory", character: "Kael", item: "Torch", quantityDelta: 1 },
      { op: "skill", character: "Kael", skill: "Stealth", delta: 1 },
      { op: "relationship", from: "Kael", to: "Mira", affinityDelta: 1 },
      { op: "factionReputation", faction: "Guild", character: "Kael", standingDelta: 1 },
      { op: "faction", faction: "Guild", influenceDelta: 1 },
      { op: "characterStatus", character: "Kael", status: "alive" },
      { op: "worldSection", title: "Current situation", content: "Rain." },
      { op: "time", worldYear: 342 },
    ] as const;
    for (const change of changes) {
      const parsed = turnCommitInputSchema.parse({ summary: "A turn", changes: [change] });
      expect(parsed.changes[0]?.op).toBe(change.op);
    }
  });

  it("validates absolute and delta stat/skill operations separately", () => {
    expect(() =>
      turnCommitInputSchema.parse({
        summary: "Bad",
        changes: [{ op: "stat", character: "Kael", key: "hp" }],
      }),
    ).toThrow();
    expect(() =>
      turnCommitInputSchema.parse({
        summary: "Bad",
        changes: [{ op: "skill", character: "Kael", skill: "Stealth" }],
      }),
    ).toThrow();

    expect(() =>
      statsSetInputSchema.parse({
        character: "Kael",
        stats: [{ key: "hp", delta: -1 }],
      }),
    ).toThrow();
    expect(() =>
      statsAdjustInputSchema.parse({
        character: "Kael",
        stats: [{ key: "hp", value: 10 }],
      }),
    ).toThrow();
    expect(() =>
      skillAssignInputSchema.parse({ character: "Kael", skill: "Stealth", delta: 10 }),
    ).toThrow();
    expect(() =>
      skillAdjustInputSchema.parse({ character: "Kael", skill: "Stealth", mastery: 10 }),
    ).toThrow();
  });

  it("accepts each optional change field as the only populated value", () => {
    const changes = [
      { op: "relationship", from: "Kael", to: "Mira", trustDelta: 1 },
      { op: "relationship", from: "Kael", to: "Mira", notes: "note" },
      { op: "factionReputation", faction: "Guild", character: "Kael", notes: "note" },
      { op: "faction", faction: "Guild", currentAgenda: "agenda" },
      { op: "characterStatus", character: "Kael", summary: "summary" },
      { op: "time", worldTimeOfDay: "night" },
    ];
    for (const change of changes) {
      const parsed = turnCommitInputSchema.parse({ summary: "A turn", changes: [change] });
      expect(parsed.changes[0]?.op).toBe(change.op);
    }
  });
});
