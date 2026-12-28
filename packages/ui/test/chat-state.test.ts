import { describe, expect, it } from "vitest";
import type { ChatState } from "@roleplay/contracts";
import { applyChatEvent, chatViewState, mergeChatSnapshot } from "../src/lib/chat-state";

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

  it("merges polled snapshots without losing streamed text or pending optimistic messages", () => {
    const current = chatViewState({
      ...baseState,
      running: true,
      messages: [
        { id: "msg_u", role: "user", text: "Hello", createdAt: 1 },
        { id: "msg_a", role: "assistant", text: "Streamed answer", createdAt: 2 },
        { id: "pending:msg_p", role: "user", text: "Pending user", createdAt: 3 },
      ],
    });
    current.liveTools = [{ id: "tool_live", name: "read", status: "running" }];

    const runningSnapshot: ChatState = {
      ...baseState,
      running: true,
      messages: [
        { id: "msg_u", role: "user", text: "Hello", createdAt: 1 },
        { id: "msg_a", role: "assistant", text: "Streamed", createdAt: 2 },
      ],
    };
    const merged = mergeChatSnapshot(current, runningSnapshot);
    expect(merged.running).toBe(true);
    expect(merged.messages).toEqual([
      { id: "msg_u", role: "user", text: "Hello", createdAt: 1 },
      { id: "msg_a", role: "assistant", text: "Streamed answer", createdAt: 2 },
      { id: "pending:msg_p", role: "user", text: "Pending user", createdAt: 3 },
    ]);
    expect(merged.liveTools).toEqual([{ id: "tool_live", name: "read", status: "running" }]);

    const completedSnapshot: ChatState = {
      ...baseState,
      running: false,
      messages: [
        { id: "msg_u", role: "user", text: "Hello", createdAt: 1 },
        { id: "msg_a", role: "assistant", text: "Final answer from server", createdAt: 2 },
        { id: "msg_p", role: "user", text: "Pending user", createdAt: 3 },
      ],
    };
    const completed = mergeChatSnapshot(current, completedSnapshot);
    expect(completed.messages).toEqual(completedSnapshot.messages);
    expect(completed.liveTools).toEqual([]);

    const withUserSnapshot: ChatState = {
      ...baseState,
      running: true,
      messages: [
        { id: "msg_u", role: "user", text: "Hello", createdAt: 1 },
        { id: "msg_p", role: "user", text: "Pending user", createdAt: 3 },
      ],
    };
    expect(mergeChatSnapshot(current, withUserSnapshot).messages).toEqual(
      withUserSnapshot.messages,
    );

    const trailingAssistant = {
      ...current,
      messages: [
        { id: "msg_u", role: "user" as const, text: "Hello", createdAt: 1 },
        { id: "msg_stream", role: "assistant" as const, text: "Live", createdAt: 4 },
      ],
    };
    expect(mergeChatSnapshot(trailingAssistant, runningSnapshot).messages.at(-1)).toEqual({
      id: "msg_stream",
      role: "assistant",
      text: "Live",
      createdAt: 4,
    });
    expect(
      mergeChatSnapshot(
        {
          ...current,
          messages: [
            { id: "msg_u", role: "user", text: "Hello", createdAt: 1 },
            { id: "pending:msg_x", role: "user", text: "Pending", createdAt: 2 },
          ],
        },
        runningSnapshot,
      ).messages.map((message) => message.id),
    ).toEqual(["msg_u", "msg_a", "pending:msg_x"]);
    expect(
      mergeChatSnapshot(
        { ...current, messages: [{ id: "msg_stream", role: "user", text: "Live", createdAt: 4 }] },
        runningSnapshot,
      ).messages,
    ).toEqual(runningSnapshot.messages);
  });
});
