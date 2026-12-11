import { describe, expect, it } from "vitest";
import { analyzeTurn, collectToolParts, lastUserIndex } from "./logic.js";

function user(text: string) {
  return { info: { id: "u1", role: "user" }, parts: [{ type: "text", text }] };
}

function assistant(tools: { name: string; input?: unknown }[]) {
  return {
    info: { id: "a1", role: "assistant" },
    parts: tools.map((tool) => ({
      type: "tool",
      name: tool.name,
      state: { input: tool.input ?? {} },
    })),
  };
}

describe("roleplay enforcer logic", () => {
  it("detects state-changing roleplay tools without a commit", () => {
    const analysis = analyzeTurn(
      [user("I bribe the guard"), assistant([{ name: "roleplay_stats_adjust" }])],
      { prefix: "roleplay_", mode: "remind", active: true },
    );
    expect(analysis.isRoleplay).toBe(true);
    expect(analysis.hasCommit).toBe(false);
    expect(analysis.changedState).toBe(true);
    expect(analysis.dirty).toBe(true);
  });

  it("does not flag a turn that committed state", () => {
    const analysis = analyzeTurn(
      [
        user("I bribe the guard"),
        assistant([{ name: "roleplay_stats_adjust" }, { name: "roleplay_turn_commit" }]),
      ],
      { prefix: "roleplay_", mode: "remind", active: true },
    );
    expect(analysis.hasCommit).toBe(true);
    expect(analysis.dirty).toBe(false);
  });

  it("detects Code Mode tool calls inside execute input", () => {
    const analysis = analyzeTurn(
      [
        user("I bribe the guard"),
        assistant([
          {
            name: "execute",
            input: { code: "await tools.roleplay.turn_commit({ summary: '...' })" },
          },
        ]),
      ],
      { prefix: "roleplay_", mode: "remind", active: true },
    );
    expect(analysis.isRoleplay).toBe(true);
    expect(analysis.hasCommit).toBe(true);
  });

  it("detects relationship and event mutations without a commit", () => {
    const relationship = analyzeTurn(
      [user("I promise her a favor"), assistant([{ name: "roleplay_relationship_set" }])],
      { prefix: "roleplay_", mode: "remind", active: true },
    );
    expect(relationship.changedState).toBe(true);
    expect(relationship.dirty).toBe(true);

    const event = analyzeTurn(
      [user("We reach the keep"), assistant([{ name: "roleplay_event_record" }])],
      { prefix: "roleplay_", mode: "remind", active: true },
    );
    expect(event.changedState).toBe(true);
    expect(event.dirty).toBe(true);
  });

  it("strict mode flags narrative-only roleplay turns", () => {
    const analysis = analyzeTurn([user("we talk"), assistant([])], {
      prefix: "roleplay_",
      mode: "strict",
      active: true,
    });
    expect(analysis.dirty).toBe(true);
  });

  it("finds the current turn in V2 session message shapes", () => {
    const messages = [
      { id: "u1", type: "user", text: "play", time: { created: 1 } },
      {
        id: "a1",
        type: "assistant",
        agent: "build",
        model: { providerID: "x", id: "y" },
        content: [
          {
            id: "t1",
            type: "tool",
            name: "roleplay_turn_commit",
            state: { status: "completed", input: {} },
          },
        ],
      },
      { id: "u2", type: "user", text: "next turn", time: { created: 3 } },
      {
        id: "a2",
        type: "assistant",
        agent: "build",
        model: { providerID: "x", id: "y" },
        content: [
          {
            id: "t2",
            type: "tool",
            name: "roleplay_stats_adjust",
            state: { status: "completed", input: {} },
          },
        ],
      },
    ];

    expect(lastUserIndex(messages)).toBe(2);
    expect(analyzeTurn(messages, { prefix: "roleplay_", mode: "remind", active: true }).dirty).toBe(
      true,
    );
  });

  it("ignores non-roleplay sessions", () => {
    const analysis = analyzeTurn([user("fix the tests"), assistant([{ name: "edit" }])], {
      prefix: "roleplay_",
      mode: "strict",
      active: false,
    });
    expect(analysis.isRoleplay).toBe(false);
    expect(analysis.dirty).toBe(false);
    expect(collectToolParts([{ parts: [{ type: "tool", name: "edit" }] }])).toHaveLength(1);
  });
});
