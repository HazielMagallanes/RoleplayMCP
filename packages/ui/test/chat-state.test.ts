import { describe, expect, it } from "vitest";
import type { ChatState } from "@roleplay/contracts";
import { applyChatEvent, chatViewState } from "../src/lib/chat-state";

const baseState: ChatState = {
  session: { id: "ses_1", title: "Chat", agent: "roleplay", model: null },
  messages: [
    { id: "msg_u", role: "user", text: "Hello", createdAt: 1 },
    {
      id: "msg_a",
      role: "assistant",
      text: "Hi",
      createdAt: 2,
      tools: [{ id: "tool_1", name: "read", status: "completed" }],
    },
  ],
  permissions: [{ id: "per_1", action: "read", resources: ["file"], message: "Approve" }],
  forms: [
    {
      id: "frm_1",
      title: "Question",
      fields: [{ key: "q0", type: "string" }],
    },
  ],
  running: false,
  truncated: ["messages"],
};

describe("chat view state", () => {
  it("hydrates snapshots and defaults the truncated list", () => {
    expect(chatViewState(baseState)).toEqual({
      session: baseState.session,
      messages: baseState.messages,
      permissions: baseState.permissions,
      forms: baseState.forms,
      running: false,
      truncated: ["messages"],
      liveTools: [],
    });
    const untruncated = { ...baseState, truncated: undefined };
    expect(chatViewState(untruncated).truncated).toEqual([]);
  });

  it("applies status, text, tool, permission and form events", () => {
    let view = chatViewState(baseState);

    view = applyChatEvent(view, { type: "status", running: true });
    expect(view.running).toBe(true);

    view = applyChatEvent(view, { type: "text", messageId: "msg_a", delta: " there" });
    expect(view.messages[1]).toMatchObject({ id: "msg_a", role: "assistant", text: "Hi there" });

    view = applyChatEvent(view, { type: "text", messageId: "msg_new", delta: "New" });
    expect(view.messages[2]).toMatchObject({
      id: "msg_new",
      role: "assistant",
      text: "New",
    });
    expect(typeof view.messages[2]?.createdAt).toBe("number");

    view = applyChatEvent(view, {
      type: "tool",
      id: "tool_1",
      name: "roleplay_turn",
      status: "running",
    });
    expect(view.liveTools).toEqual([{ id: "tool_1", name: "roleplay_turn", status: "running" }]);
    view = applyChatEvent(view, { type: "tool", id: "tool_1", status: "failed" });
    expect(view.liveTools).toEqual([{ id: "tool_1", name: "roleplay_turn", status: "failed" }]);
    view = applyChatEvent(view, { type: "tool", id: "tool_2", status: "completed" });
    expect(view.liveTools[1]).toEqual({ id: "tool_2", name: "Tool", status: "completed" });
    view = applyChatEvent(view, {
      type: "tool",
      id: "tool_1",
      name: "roleplay_turn",
      status: "running",
    });
    expect(view.liveTools[0]).toEqual({
      id: "tool_1",
      name: "roleplay_turn",
      status: "running",
    });

    view = {
      ...view,
      permissions: [
        ...view.permissions,
        { id: "per_other", action: "list", resources: [], message: null },
      ],
      forms: [
        ...view.forms,
        { id: "frm_other", title: "Other", fields: [{ key: "q1", type: "string" }] },
      ],
    };
    view = applyChatEvent(view, {
      type: "permission",
      permission: { id: "per_1", action: "read", resources: ["other"], message: null },
    });
    expect(view.permissions).toEqual([
      { id: "per_1", action: "read", resources: ["other"], message: null },
      { id: "per_other", action: "list", resources: [], message: null },
    ]);
    view = applyChatEvent(view, {
      type: "permission",
      permission: { id: "per_2", action: "write", resources: [], message: null },
    });
    expect(view.permissions).toHaveLength(3);
    view = applyChatEvent(view, { type: "permission_replied", requestId: "per_1" });
    expect(view.permissions.map((entry) => entry.id)).toEqual(["per_other", "per_2"]);

    view = applyChatEvent(view, {
      type: "form",
      form: { id: "frm_1", title: "Updated", fields: [{ key: "q0", type: "boolean" }] },
    });
    expect(view.forms[0]).toEqual({
      id: "frm_1",
      title: "Updated",
      fields: [{ key: "q0", type: "boolean" }],
    });
    view = applyChatEvent(view, {
      type: "form",
      form: { id: "frm_2", title: "Second", fields: [{ key: "q1", type: "string" }] },
    });
    expect(view.forms).toHaveLength(3);
    view = applyChatEvent(view, { type: "form_settled", formId: "frm_1" });
    expect(view.forms.map((entry) => entry.id)).toEqual(["frm_other", "frm_2"]);

    view = applyChatEvent(view, { type: "status", running: false, outcome: "succeeded" });
    expect(view.running).toBe(false);
    expect(view.liveTools).toEqual([]);
  });
});
