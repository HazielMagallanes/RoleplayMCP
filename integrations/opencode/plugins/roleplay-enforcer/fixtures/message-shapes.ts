/**
 * Small dummy message-shape fixtures used by the enforcer contract tests.
 * These are intentionally synthetic: no real session, campaign or user data.
 */
export interface EnforcerFixture {
  name: string;
  messages: unknown[];
  mode: "remind" | "strict";
  active: boolean;
  agentName?: string;
  expect: { agent?: string; isRoleplay: boolean; changedState?: boolean; dirty: boolean };
}

const buildToolInput = {
  filePath: "docs/audit.md",
  content: "roleplay_* campaign_update character_update turn_commit",
};

export const ENFORCER_FIXTURES: EnforcerFixture[] = [
  {
    name: "v1 build session with roleplay words in a write input",
    mode: "strict",
    active: true,
    messages: [
      { info: { id: "u1", role: "user" }, parts: [{ type: "text", text: "fix the audit" }] },
      {
        info: { id: "a1", role: "assistant", agent: "build" },
        parts: [{ type: "tool", name: "write", state: { input: buildToolInput } }],
      },
    ],
    expect: { agent: "build", isRoleplay: false, dirty: false },
  },
  {
    name: "v1 build session using Code Mode with roleplay text",
    mode: "remind",
    active: true,
    messages: [
      { info: { id: "u1", role: "user" }, parts: [{ type: "text", text: "run the audit" }] },
      {
        info: { id: "a1", role: "assistant", agent: "build" },
        parts: [
          {
            type: "tool",
            name: "execute",
            state: { input: { code: "await tools.roleplay.turn_commit({})" } },
          },
        ],
      },
    ],
    expect: { agent: "build", isRoleplay: false, dirty: false },
  },
  {
    name: "v1 roleplay session with a state tool",
    mode: "remind",
    active: false,
    messages: [
      { info: { id: "u1", role: "user" }, parts: [{ type: "text", text: "play" }] },
      {
        info: { id: "a1", role: "assistant", agent: "roleplay" },
        parts: [{ type: "tool", name: "roleplay_stats_adjust", state: { input: {} } }],
      },
    ],
    expect: { agent: "roleplay", isRoleplay: true, changedState: true, dirty: true },
  },
  {
    name: "v2 build session with an exact roleplay tool name",
    mode: "remind",
    active: true,
    messages: [
      { id: "u1", type: "user", text: "audit" },
      {
        id: "a1",
        type: "assistant",
        agent: "build",
        content: [{ type: "tool", name: "roleplay_stats_adjust", state: { input: {} } }],
      },
    ],
    expect: { agent: "build", isRoleplay: false, dirty: false },
  },
  {
    name: "v2 roleplay session with a state tool",
    mode: "remind",
    active: false,
    messages: [
      { id: "u1", type: "user", text: "play" },
      {
        id: "a1",
        type: "assistant",
        agent: "roleplay",
        content: [{ type: "tool", name: "roleplay_event_record", state: { input: {} } }],
      },
    ],
    expect: { agent: "roleplay", isRoleplay: true, changedState: true, dirty: true },
  },
  {
    name: "legacy roleplay session without an agent field",
    mode: "remind",
    active: false,
    messages: [
      { info: { id: "u1", role: "user" }, parts: [{ type: "text", text: "play" }] },
      {
        info: { id: "a1", role: "assistant" },
        parts: [{ type: "tool", name: "roleplay_turn_commit", state: { input: {} } }],
      },
    ],
    expect: { isRoleplay: true, dirty: false },
  },
];
