import { describe, expect, it } from "vitest";
import {
  analyzeTurn,
  collectToolParts,
  lastUserIndex,
  latestAgent,
  normalizeAgentName,
  stringify,
} from "./logic.js";

function user(text: string) {
  return { info: { id: "u1", role: "user" }, parts: [{ type: "text", text }] };
}

function assistant(tools: { name: string; input?: unknown }[], agent: string | null = "roleplay") {
  return {
    info: { id: "a1", role: "assistant", ...(agent ? { agent } : {}) },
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
    expect(analysis.agent).toBe("roleplay");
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

  it("detects Code Mode tool calls inside execute input for the roleplay agent", () => {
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

  it("ignores roleplay words in tool inputs of a build session", () => {
    const analysis = analyzeTurn(
      [
        user("Fix the audit docs"),
        assistant(
          [
            {
              name: "write",
              input: {
                filePath: "docs/audit.md",
                content: "roleplay_* campaign_update turn_commit roleplay_stats_adjust",
              },
            },
            {
              name: "execute",
              input: { code: "await tools.roleplay.turn_commit({ summary: '...' })" },
            },
          ],
          "build",
        ),
      ],
      { prefix: "roleplay_", mode: "strict", active: true },
    );
    expect(analysis.agent).toBe("build");
    expect(analysis.isRoleplay).toBe(false);
    expect(analysis.hasCommit).toBe(false);
    expect(analysis.changedState).toBe(false);
    expect(analysis.dirty).toBe(false);
  });

  it("ignores even an exact roleplay tool name under a build agent", () => {
    const analysis = analyzeTurn(
      [user("not roleplay"), assistant([{ name: "roleplay_stats_adjust" }], "build")],
      { prefix: "roleplay_", mode: "remind", active: true },
    );
    expect(analysis.isRoleplay).toBe(false);
    expect(analysis.dirty).toBe(false);
  });

  it("does not scan tool inputs as state changes in remind mode", () => {
    const analysis = analyzeTurn(
      [
        user("update the docs"),
        assistant([{ name: "write", input: { content: "campaign_update character_update" } }]),
      ],
      { prefix: "roleplay_", mode: "remind", active: true },
    );
    expect(analysis.isRoleplay).toBe(true);
    expect(analysis.changedState).toBe(false);
    expect(analysis.dirty).toBe(false);
  });

  it("supports a renamed roleplay agent", () => {
    const messages = [user("play"), assistant([{ name: "roleplay_stats_adjust" }], "roleplay-gm")];
    expect(
      analyzeTurn(messages, {
        prefix: "roleplay_",
        mode: "strict",
        active: false,
        agentName: "roleplay-gm",
      }).isRoleplay,
    ).toBe(true);
    expect(
      analyzeTurn(messages, { prefix: "roleplay_", mode: "strict", active: false }).isRoleplay,
    ).toBe(false);
  });

  it("normalizes agent names and defaults blank values to roleplay", () => {
    expect(normalizeAgentName("  Roleplay.MD ")).toBe("roleplay");
    expect(normalizeAgentName("")).toBe("roleplay");
    expect(normalizeAgentName(undefined)).toBe("roleplay");
    expect(normalizeAgentName("Roleplay-GM")).toBe("roleplay-gm");
  });

  it("detects relationships and events without a commit", () => {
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
        agent: "roleplay",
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
    expect(latestAgent(messages)).toBe("build");
    expect(analyzeTurn(messages, { prefix: "roleplay_", mode: "remind", active: true }).dirty).toBe(
      false,
    );
  });

  it("supports legacy messages without an agent using exact tool names", () => {
    const analysis = analyzeTurn(
      [user("play"), assistant([{ name: "roleplay_stats_adjust" }], null)],
      { prefix: "roleplay_", mode: "remind", active: false },
    );
    expect(analysis.agent).toBeUndefined();
    expect(analysis.isRoleplay).toBe(true);
    expect(analysis.dirty).toBe(true);
  });

  it("ignores non-roleplay sessions", () => {
    const analysis = analyzeTurn([user("fix the tests"), assistant([{ name: "edit" }], "build")], {
      prefix: "roleplay_",
      mode: "strict",
      active: false,
    });
    expect(analysis.isRoleplay).toBe(false);
    expect(analysis.dirty).toBe(false);
    expect(collectToolParts([{ parts: [{ type: "tool", name: "edit" }] }])).toHaveLength(1);
  });
});

describe("roleplay enforcer logic edge paths", () => {
  it("stringifies circular values and handles missing user messages", () => {
    const circular: Record<string, unknown> = {};
    circular.self = circular;
    expect(stringify(circular)).toBe("[object Object]");
    expect(stringify(10n)).toBe("10");
    expect(lastUserIndex([])).toBe(-1);
    expect(lastUserIndex([{ role: "assistant" }])).toBe(-1);
    expect(lastUserIndex([{ role: 7 }])).toBe(-1);
    expect(lastUserIndex([{ id: "u1", role: "user" }])).toBe(0);
    expect(latestAgent([{ info: { agent: "roleplay" } }])).toBe("roleplay");
    expect(latestAgent([{ agent: "build" }])).toBe("build");
  });

  it("handles mcp-prefixed tools, blank prefixes and non-string message ids", () => {
    const mcpTurn = analyzeTurn(
      [user("commit"), assistant([{ name: "mcp__roleplay__turn_commit" }])],
      { prefix: "roleplay_", mode: "remind", active: false },
    );
    expect(mcpTurn.isRoleplay).toBe(true);
    expect(mcpTurn.hasCommit).toBe(true);

    const blankPrefix = analyzeTurn(
      [user("play"), assistant([{ name: "roleplay_stats_adjust" }], "roleplay")],
      { prefix: " ", mode: "remind", active: false },
    );
    expect(blankPrefix.isRoleplay).toBe(true);
    expect(blankPrefix.changedState).toBe(false);

    const noUser = analyzeTurn([assistant([{ name: "roleplay_stats_adjust" }], "roleplay")], {
      prefix: "roleplay_",
      mode: "remind",
      active: true,
    });
    expect(noUser.dirty).toBe(true);

    const nonStringId = analyzeTurn(
      [
        user("play"),
        {
          info: { id: 7, role: "assistant", agent: "roleplay" },
          parts: [{ type: "tool", name: "roleplay_stats_adjust", state: { input: {} } }],
        },
      ],
      { prefix: "roleplay_", mode: "remind", active: true },
    );
    expect(nonStringId.assistantMessageID).toBeUndefined();
    expect(nonStringId.dirty).toBe(true);
  });

  it("handles non-roleplay agents and roleplay tools without ids", () => {
    const unknownBuildId = analyzeTurn(
      [
        user("fix"),
        {
          info: { role: "assistant", agent: "build" },
          parts: [{ type: "tool", name: "write", state: { input: { content: "roleplay_" } } }],
        },
      ],
      { prefix: "roleplay_", mode: "strict", active: true },
    );
    expect(unknownBuildId).toMatchObject({ agent: "build", isRoleplay: false, dirty: false });
    expect("assistantMessageID" in unknownBuildId).toBe(false);

    const roleplayWithoutId = analyzeTurn(
      [
        user("play"),
        {
          info: { role: "assistant", agent: "roleplay" },
          parts: [{ type: "tool", name: "roleplay_stats_adjust", state: { input: {} } }],
        },
      ],
      { prefix: "roleplay_", mode: "remind", active: true },
    );
    expect("assistantMessageID" in roleplayWithoutId).toBe(false);
    expect(roleplayWithoutId.dirty).toBe(true);
  });

  it("handles code mode tools with missing input values", () => {
    const analysis = analyzeTurn(
      [
        user("inspect"),
        {
          info: { id: "a1", role: "assistant", agent: "roleplay" },
          parts: [
            { type: "tool", name: "execute", state: {} },
            { type: "tool", name: "write", state: { input: { content: "x" } } },
          ],
        },
      ],
      { prefix: "roleplay_", mode: "strict", active: true },
    );
    expect(analysis.isRoleplay).toBe(true);
    expect(analysis.hasCommit).toBe(false);
    expect(analysis.dirty).toBe(true);
  });
});
