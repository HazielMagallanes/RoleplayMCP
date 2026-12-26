import { describe, expect, it } from "vitest";
import {
  chatEventSchema,
  chatFormCancelSchema,
  chatFormReplySchema,
  chatMessageInputSchema,
  chatPermissionReplySchema,
  chatStateSchema,
} from "../src/index.js";

describe("chat contracts", () => {
  it("validates chat message and action inputs", () => {
    expect(chatMessageInputSchema.parse({ text: "  Continue the scene.  " })).toEqual({
      text: "Continue the scene.",
    });
    expect(chatMessageInputSchema.safeParse({ text: "   " }).success).toBe(false);
    expect(chatMessageInputSchema.safeParse({ text: "x".repeat(50_001) }).success).toBe(false);
    expect(chatPermissionReplySchema.parse({ decision: "always" })).toEqual({
      decision: "always",
    });
    expect(chatPermissionReplySchema.safeParse({ decision: "sometimes" }).success).toBe(false);
    expect(
      chatFormReplySchema.parse({ answer: { q0: "Blue", q1: ["A", "B"], q2: 3, q3: true } }),
    ).toMatchObject({ answer: { q0: "Blue" } });
    expect(chatFormReplySchema.safeParse({ answer: { q0: { invalid: true } } }).success).toBe(
      false,
    );
    expect(chatFormCancelSchema.parse({})).toEqual({});
    expect(chatFormCancelSchema.parse({ message: " Skip " })).toEqual({ message: "Skip" });
  });

  it("validates chat state snapshots", () => {
    const state = {
      session: {
        id: "ses_1",
        title: "Chat",
        agent: "roleplay",
        model: { providerID: "p", id: "m" },
      },
      messages: [
        { id: "msg_1", role: "user", text: "Hello", createdAt: 1 },
        {
          id: "msg_2",
          role: "assistant",
          text: "Hi",
          createdAt: 2,
          tools: [{ id: "tool_1", name: "roleplay_turn_commit", status: "completed" }],
        },
      ],
      permissions: [{ id: "per_1", action: "read", resources: ["file"], message: null }],
      forms: [
        {
          id: "frm_1",
          title: "Question",
          fields: [
            {
              key: "q0",
              type: "string",
              title: "Choice",
              options: [{ value: "a", label: "A" }],
              custom: true,
            },
          ],
        },
      ],
      running: true,
      truncated: ["messages"],
    };
    expect(chatStateSchema.parse(state)).toMatchObject({ running: true });
    expect(
      chatStateSchema.safeParse({ ...state, session: { ...state.session, model: null } }).success,
    ).toBe(true);
    expect(chatStateSchema.safeParse({ ...state, forms: [{ id: "bad" }] }).success).toBe(false);
  });

  it("validates every chat event variant", () => {
    const events = [
      { type: "status", running: true },
      { type: "status", running: false, outcome: "succeeded" },
      { type: "text", messageId: "msg_1", delta: "Hi" },
      { type: "tool", id: "tool_1", name: "read", status: "running" },
      { type: "tool", id: "tool_1", status: "failed" },
      {
        type: "permission",
        permission: { id: "per_1", action: "read", resources: ["*"], message: null },
      },
      { type: "permission_replied", requestId: "per_1" },
      {
        type: "form",
        form: {
          id: "frm_1",
          title: "Question",
          fields: [{ key: "q0", type: "boolean" }],
        },
      },
      { type: "form_settled", formId: "frm_1" },
    ];
    for (const event of events) {
      expect(chatEventSchema.safeParse(event).success, JSON.stringify(event)).toBe(true);
    }
    expect(chatEventSchema.safeParse({ type: "status" }).success).toBe(false);
    expect(chatEventSchema.safeParse({ type: "unknown" }).success).toBe(false);
  });
});
