import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import type { ChatEvent, ChatForm, ChatState } from "@roleplay/contracts";
import "../src/i18n";
import { ChatPage } from "../src/pages/ChatPage";
import * as api from "@/lib/api";
import * as chatStream from "@/lib/chat-stream";
import { renderWithProviders } from "./helpers";

vi.mock("@/components/CampaignLayout", () => ({
  useCampaign: () => ({
    campaign: "demo",
    detail: { id: "campaign-1", slug: "demo", name: "Demo Crown" },
  }),
}));

vi.mock("@/lib/api", () => ({
  getChatState: vi.fn(),
  listChatSessions: vi.fn(),
  linkChatSession: vi.fn(),
  sendChatMessage: vi.fn(),
  interruptChat: vi.fn(),
  replyChatPermission: vi.fn(),
  replyChatForm: vi.fn(),
  cancelChatForm: vi.fn(),
}));

vi.mock("@/lib/chat-stream", () => ({
  openChatEventStream: vi.fn(),
}));

interface StreamHandle {
  campaign: string;
  signal: AbortSignal;
  onEvent: (event: ChatEvent) => void;
  resolve: () => void;
  reject: (error: unknown) => void;
}

let streams: StreamHandle[] = [];

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function chatState(overrides: Partial<ChatState> = {}): ChatState {
  return {
    session: { id: "ses_1", title: "Chat: Demo Crown", agent: "roleplay", model: null },
    messages: [],
    permissions: [],
    forms: [],
    running: false,
    ...overrides,
  };
}

const questionForm: ChatForm = {
  id: "frm_1",
  title: "Clarify action",
  fields: [
    { key: "note", type: "string", title: "Note", required: true, description: "Add a note" },
    { key: "flag", type: "boolean", title: "Confirm", default: true },
  ],
};

const secondForm: ChatForm = {
  id: "frm_2",
  title: "Secondary question",
  fields: [{ key: "choice", type: "string", options: [{ value: "a", label: "A" }] }],
};

function setDesktop(desktop: boolean): void {
  if (desktop) {
    (globalThis as { __ROLEPLAY_DESKTOP__?: { apiBaseUrl: string } }).__ROLEPLAY_DESKTOP__ = {
      apiBaseUrl: "http://127.0.0.1:51234",
    };
  } else {
    delete (globalThis as { __ROLEPLAY_DESKTOP__?: unknown }).__ROLEPLAY_DESKTOP__;
  }
}

beforeEach(() => {
  vi.clearAllMocks();
  streams = [];
  setDesktop(true);
  vi.mocked(chatStream.openChatEventStream).mockImplementation((campaign, signal, onEvent) => {
    let resolveStream!: () => void;
    let rejectStream!: (error: unknown) => void;
    const promise = new Promise<void>((resolve, reject) => {
      resolveStream = resolve;
      rejectStream = reject;
    });
    streams.push({
      campaign,
      signal,
      onEvent,
      resolve: resolveStream,
      reject: rejectStream,
    });
    return promise;
  });
  vi.mocked(api.getChatState).mockResolvedValue(chatState());
  vi.mocked(api.listChatSessions).mockResolvedValue({
    sessions: [
      {
        id: "ses_existing",
        title: "Running session",
        agent: "roleplay",
        model: { providerID: "test-provider", id: "test-model" },
        createdAt: 1,
        updatedAt: Date.UTC(2026, 0, 2),
        directory: "/campaigns/demo",
        running: false,
        linkedCampaign: null,
      },
    ],
    nextCursor: null,
  });
  vi.mocked(api.linkChatSession).mockResolvedValue(chatState());
  vi.mocked(api.sendChatMessage).mockResolvedValue({
    accepted: true,
    messageId: "msg_new",
    createdAt: 10,
  });
  vi.mocked(api.interruptChat).mockResolvedValue({ interrupted: true });
  vi.mocked(api.replyChatPermission).mockResolvedValue({ ok: true });
  vi.mocked(api.replyChatForm).mockResolvedValue({ ok: true });
  vi.mocked(api.cancelChatForm).mockResolvedValue({ ok: true });
});

afterEach(() => {
  vi.useRealTimers();
  delete (globalThis as { __ROLEPLAY_DESKTOP__?: unknown }).__ROLEPLAY_DESKTOP__;
});

async function renderLoaded(state: ChatState = chatState()) {
  vi.mocked(api.getChatState).mockResolvedValue(state);
  const view = renderWithProviders(<ChatPage />);
  await screen.findByRole("form", { name: "Message composer" });
  await waitFor(() => expect(streams).toHaveLength(1));
  return view;
}

async function emit(handle: StreamHandle, event: ChatEvent): Promise<void> {
  await act(async () => {
    handle.onEvent(event);
  });
}

describe("ChatPage", () => {
  it("explains that chat is desktop-only outside the desktop runtime", () => {
    setDesktop(false);
    renderWithProviders(<ChatPage />);
    expect(screen.getByRole("heading", { level: 1, name: "Campaign Chat" })).toBeInTheDocument();
    expect(screen.getByText("Chat lives in the desktop app")).toBeInTheDocument();
    expect(api.getChatState).not.toHaveBeenCalled();
    expect(chatStream.openChatEventStream).not.toHaveBeenCalled();
  });

  it("shows loading, recovers from initial errors and renders the empty conversation", async () => {
    const pending = deferred<ChatState>();
    vi.mocked(api.getChatState)
      .mockReturnValueOnce(pending.promise)
      .mockResolvedValueOnce(chatState());
    renderWithProviders(<ChatPage />);
    expect(screen.getByRole("status", { name: "Loading…" })).toBeInTheDocument();
    await act(async () => {
      pending.reject(new Error("OpenCode unavailable."));
    });
    expect(await screen.findByRole("alert")).toHaveTextContent("OpenCode unavailable.");
    expect(chatStream.openChatEventStream).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByRole("form", { name: "Message composer" })).toBeInTheDocument();
    expect(screen.getByText("The table is quiet")).toBeInTheDocument();
    expect(screen.queryByRole("complementary")).not.toBeInTheDocument();
    await waitFor(() => expect(streams).toHaveLength(1));
    expect(api.getChatState).toHaveBeenCalledTimes(2);
  });

  it("renders a loaded snapshot with history, tools, truncation and running state", async () => {
    await renderLoaded(
      chatState({
        messages: [
          { id: "msg_u", role: "user", text: "Line one\nLine two", createdAt: 1 },
          {
            id: "msg_a",
            role: "assistant",
            text: "The harbor **glows**.",
            createdAt: 2,
            tools: [
              { id: "tool_running", name: "roleplay_context", status: "running" },
              { id: "tool_done", name: "roleplay_turn", status: "completed" },
              { id: "tool_failed", name: "roleplay_image", status: "failed" },
            ],
          },
        ],
        truncated: ["messages"],
        running: true,
      }),
    );
    expect(
      screen.getByText("Older messages in this chat were shortened for display."),
    ).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("The Roleplay agent is replying…");
    expect(screen.getByLabelText("You")).toHaveTextContent("Line one");
    expect(screen.getByLabelText("Roleplay agent")).toHaveTextContent("The harbor glows.");
    const toolList = screen.getByRole("list", { name: "Tool activity" });
    expect(toolList).toHaveTextContent("roleplay_contextrunning");
    expect(toolList).toHaveTextContent("roleplay_turncompleted");
    expect(toolList).toHaveTextContent("roleplay_imagefailed");
    expect(screen.getByRole("button", { name: "Stop" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Change session" })).toBeDisabled();
    const conversation = screen.getByRole("region", { name: "Conversation" });
    const composer = within(conversation).getByRole("form", { name: "Message composer" });
    const articles = within(conversation).getAllByRole("article");
    expect(articles.map((article) => article.getAttribute("aria-label"))).toEqual([
      "Roleplay agent",
      "You",
    ]);
    expect(composer.compareDocumentPosition(articles[0]!) & Node.DOCUMENT_POSITION_FOLLOWING).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
  });

  it("renders new streamed messages above older history", async () => {
    await renderLoaded(
      chatState({
        messages: [{ id: "msg_old", role: "user", text: "Older message", createdAt: 1 }],
      }),
    );
    const handle = streams[0]!;
    await emit(handle, { type: "text", messageId: "msg_newest", delta: "Newest reply" });
    const conversation = screen.getByRole("region", { name: "Conversation" });
    const articles = within(conversation).getAllByRole("article");
    expect(articles).toHaveLength(2);
    expect(articles[0]).toHaveTextContent("Newest reply");
    expect(articles[1]).toHaveTextContent("Older message");
  });

  it("applies streamed events and refreshes state when execution ends", async () => {
    await renderLoaded();
    vi.mocked(api.getChatState).mockResolvedValue(
      chatState({
        messages: [
          { id: "msg_u", role: "user", text: "Hello", createdAt: 1 },
          { id: "msg_a", role: "assistant", text: "Hello back", createdAt: 2 },
        ],
      }),
    );
    const handle = streams[0]!;
    const conversation = screen.getByRole("region", { name: "Conversation" });

    await emit(handle, { type: "status", running: true });
    expect(screen.getByText("The Roleplay agent is replying…")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Stop" })).toBeInTheDocument();

    await emit(handle, { type: "tool", id: "t1", name: "read", status: "running" });
    expect(screen.getByText("Tool activity", { selector: "h2" })).toBeInTheDocument();
    expect(screen.getByText("read")).toBeInTheDocument();
    await emit(handle, { type: "tool", id: "t1", status: "completed" });
    expect(screen.getByText("completed")).toBeInTheDocument();
    await emit(handle, { type: "tool", id: "t2", status: "failed" });
    expect(screen.getByText("Tool")).toBeInTheDocument();
    expect(screen.getByText("failed")).toBeInTheDocument();

    await emit(handle, { type: "text", messageId: "msg_stream", delta: "Hel" });
    await emit(handle, { type: "text", messageId: "msg_stream", delta: "lo" });
    expect(screen.getByLabelText("Roleplay agent")).toHaveTextContent("Hello");

    await emit(handle, {
      type: "permission",
      permission: { id: "per_1", action: "read", resources: ["file"], message: "Approve" },
    });
    expect(screen.getByRole("complementary")).toBeInTheDocument();
    expect(screen.getByText("Approve")).toBeInTheDocument();
    await emit(handle, {
      type: "permission",
      permission: { id: "per_1", action: "write", resources: [], message: null },
    });
    expect(screen.getByText("write")).toBeInTheDocument();
    await emit(handle, { type: "permission_replied", requestId: "per_1" });
    expect(screen.queryByRole("complementary")).not.toBeInTheDocument();

    await emit(handle, { type: "form", form: questionForm });
    expect(screen.getByRole("heading", { name: "Clarify action" })).toBeInTheDocument();
    await emit(handle, { type: "form", form: { ...questionForm, title: "Updated action" } });
    expect(screen.getByRole("heading", { name: "Updated action" })).toBeInTheDocument();
    await emit(handle, { type: "form", form: secondForm });
    expect(screen.getByRole("heading", { name: "Secondary question" })).toBeInTheDocument();
    await emit(handle, { type: "form_settled", formId: "frm_2" });
    expect(screen.queryByRole("heading", { name: "Secondary question" })).not.toBeInTheDocument();

    await emit(handle, { type: "status", running: false, outcome: "succeeded" });
    await waitFor(() => expect(api.getChatState).toHaveBeenCalledTimes(2));
    expect(await screen.findByText("Hello back")).toBeInTheDocument();
    expect(within(conversation).getAllByRole("article")[0]).toHaveTextContent("Hello back");
    expect(screen.queryByText("The Roleplay agent is replying…")).not.toBeInTheDocument();
    expect(screen.queryByText("Tool activity", { selector: "h2" })).not.toBeInTheDocument();
  });

  it("sends messages, blocks duplicate submits and interrupts the agent", async () => {
    await renderLoaded();
    const form = screen.getByRole("form", { name: "Message composer" });
    const send = screen.getByRole("button", { name: "Send" });
    expect(send).toBeDisabled();
    fireEvent.submit(form);
    expect(api.sendChatMessage).not.toHaveBeenCalled();

    const sendPending = deferred<{ accepted: true; messageId: string; createdAt: number }>();
    vi.mocked(api.sendChatMessage).mockReturnValueOnce(sendPending.promise);
    fireEvent.change(screen.getByLabelText("Message"), { target: { value: "  Hello there  " } });
    expect(send).toBeEnabled();
    fireEvent.click(send);
    expect(api.sendChatMessage).toHaveBeenCalledWith("demo", "Hello there");
    fireEvent.submit(form);
    expect(api.sendChatMessage).toHaveBeenCalledTimes(1);
    await act(async () => {
      sendPending.resolve({ accepted: true, messageId: "msg_new", createdAt: 10 });
      await Promise.resolve();
    });
    expect(screen.getByLabelText("Message")).toHaveValue("");
    expect(screen.getByRole("status")).toHaveTextContent("The Roleplay agent is replying…");
    fireEvent.submit(form);
    expect(api.sendChatMessage).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: "Stop" }));
    await waitFor(() => expect(api.interruptChat).toHaveBeenCalledWith("demo"));
    await waitFor(() => expect(screen.queryByRole("status")).not.toBeInTheDocument());
    expect(screen.queryByRole("button", { name: "Stop" })).not.toBeInTheDocument();
  });

  it("polls snapshots to show the reply when the event stream stays silent", async () => {
    const oldReply = {
      id: "msg_old",
      role: "assistant" as const,
      text: "Old reply",
      createdAt: 1,
    };
    await renderLoaded(chatState({ messages: [oldReply] }));
    vi.useFakeTimers();
    vi.mocked(api.sendChatMessage).mockResolvedValue({
      accepted: true,
      messageId: "msg_send",
      createdAt: 100,
    });
    vi.mocked(api.getChatState)
      .mockReset()
      .mockRejectedValueOnce(new Error("poll failed"))
      .mockResolvedValueOnce(chatState({ running: false, messages: [oldReply] }))
      .mockResolvedValueOnce(
        chatState({
          running: true,
          messages: [oldReply, { id: "msg_user", role: "user", text: "Ping", createdAt: 100 }],
        }),
      )
      .mockResolvedValue(
        chatState({
          running: false,
          messages: [
            oldReply,
            { id: "msg_user", role: "user", text: "Ping", createdAt: 100 },
            { id: "msg_reply", role: "assistant", text: "Pong", createdAt: 200 },
          ],
        }),
      );

    fireEvent.change(screen.getByLabelText("Message"), { target: { value: "Ping" } });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    await act(async () => {
      await Promise.resolve();
    });
    expect(screen.getByText("Ping")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Stop" })).toBeInTheDocument();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1_000);
    });
    expect(api.getChatState).toHaveBeenCalledTimes(1);
    expect(screen.getByText("Ping")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Stop" })).toBeInTheDocument();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1_000);
    });
    expect(api.getChatState).toHaveBeenCalledTimes(2);
    expect(screen.getByText("Ping")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Stop" })).toBeInTheDocument();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1_000);
    });
    expect(api.getChatState).toHaveBeenCalledTimes(3);
    expect(screen.queryByText("Pong")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Stop" })).toBeInTheDocument();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1_000);
    });
    expect(api.getChatState).toHaveBeenCalledTimes(4);
    expect(screen.getByText("Pong")).toBeInTheDocument();
    const conversation = screen.getByRole("region", { name: "Conversation" });
    expect(within(conversation).getAllByRole("article")[0]).toHaveTextContent("Pong");
    expect(screen.queryByRole("button", { name: "Stop" })).not.toBeInTheDocument();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(5_000);
    });
    expect(api.getChatState).toHaveBeenCalledTimes(4);
  });

  it("stops reply polling after the timeout", async () => {
    await renderLoaded();
    vi.useFakeTimers();
    vi.mocked(api.sendChatMessage).mockResolvedValue({
      accepted: true,
      messageId: "msg_send",
      createdAt: 1,
    });
    vi.mocked(api.getChatState)
      .mockReset()
      .mockResolvedValue(chatState({ running: true }));

    fireEvent.change(screen.getByLabelText("Message"), { target: { value: "Wait" } });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    await act(async () => {
      await Promise.resolve();
    });
    vi.setSystemTime(Date.now() + 5 * 60_000 + 1);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1_000);
    });
    expect(api.getChatState).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: "Stop" })).not.toBeInTheDocument();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5_000);
    });
    expect(api.getChatState).not.toHaveBeenCalled();
  });

  it("stops polling and ignores late poll failures after unmount", async () => {
    const view = await renderLoaded();
    vi.useFakeTimers();
    const pending = deferred<ChatState>();
    vi.mocked(api.sendChatMessage).mockResolvedValue({
      accepted: true,
      messageId: "msg_send",
      createdAt: 1,
    });
    vi.mocked(api.getChatState).mockReset().mockReturnValueOnce(pending.promise);

    fireEvent.change(screen.getByLabelText("Message"), { target: { value: "Ping" } });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    await act(async () => {
      await Promise.resolve();
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1_000);
    });
    expect(api.getChatState).toHaveBeenCalledTimes(1);

    view.unmount();
    await act(async () => {
      pending.reject(new Error("late poll failure"));
      await Promise.resolve();
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5_000);
    });
    expect(api.getChatState).toHaveBeenCalledTimes(1);
  });

  it("ignores a resolved poll snapshot after unmount", async () => {
    const view = await renderLoaded();
    vi.useFakeTimers();
    const pending = deferred<ChatState>();
    vi.mocked(api.sendChatMessage).mockResolvedValue({
      accepted: true,
      messageId: "msg_send",
      createdAt: 1,
    });
    vi.mocked(api.getChatState).mockReset().mockReturnValueOnce(pending.promise);

    fireEvent.change(screen.getByLabelText("Message"), { target: { value: "Ping" } });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    await act(async () => {
      await Promise.resolve();
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1_000);
    });
    view.unmount();
    await act(async () => {
      pending.resolve(chatState({ running: false }));
      await Promise.resolve();
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5_000);
    });
    expect(api.getChatState).toHaveBeenCalledTimes(1);
  });

  it("surfaces action errors without losing the draft", async () => {
    await renderLoaded();
    const message = screen.getByLabelText("Message");
    vi.mocked(api.sendChatMessage).mockRejectedValueOnce(new Error("Send failed."));
    fireEvent.change(message, { target: { value: "Try once" } });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Send failed.");
    expect(message).toHaveValue("Try once");

    vi.mocked(api.sendChatMessage).mockRejectedValueOnce("offline");
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    await waitFor(() =>
      expect(screen.getByRole("alert")).toHaveTextContent("That action could not be completed."),
    );
    expect(message).toHaveValue("Try once");
  });

  it("answers permissions and forms, including pending guards and errors", async () => {
    await renderLoaded(
      chatState({
        permissions: [
          { id: "per_1", action: "read", resources: ["file"], message: "Approve reading" },
          { id: "per_2", action: "write", resources: [], message: null },
          { id: "per_3", action: "delete", resources: ["*"], message: null },
        ],
        forms: [questionForm, secondForm],
      }),
    );
    const complementary = screen.getByRole("complementary");
    expect(complementary).toHaveTextContent("Permissions");
    expect(complementary).toHaveTextContent("Questions");
    const question = screen.getByRole("form", { name: "Clarify action" });
    const readCard = screen.getByText("read").closest("article") as HTMLElement;
    const writeCard = screen.getByText("write").closest("article") as HTMLElement;
    const deleteCard = screen.getByText("delete").closest("article") as HTMLElement;

    const permissionPending = deferred<{ ok: true }>();
    vi.mocked(api.replyChatPermission).mockReturnValueOnce(permissionPending.promise);
    fireEvent.click(within(readCard).getByRole("button", { name: "Allow once" }));
    expect(api.replyChatPermission).toHaveBeenCalledWith("demo", "per_1", "once");
    fireEvent.submit(question);
    expect(api.replyChatForm).not.toHaveBeenCalled();
    await act(async () => {
      permissionPending.resolve({ ok: true });
      await Promise.resolve();
    });
    expect(screen.queryByText("read")).not.toBeInTheDocument();

    fireEvent.click(within(writeCard).getByRole("button", { name: "Always allow" }));
    await waitFor(() =>
      expect(api.replyChatPermission).toHaveBeenCalledWith("demo", "per_2", "always"),
    );
    await waitFor(() => expect(screen.queryByText("write")).not.toBeInTheDocument());

    vi.mocked(api.replyChatPermission).mockRejectedValueOnce(new Error("Permission failed."));
    fireEvent.click(within(deleteCard).getByRole("button", { name: "Reject" }));
    await waitFor(() =>
      expect(api.replyChatPermission).toHaveBeenCalledWith("demo", "per_3", "reject"),
    );
    expect(await screen.findByRole("alert")).toHaveTextContent("Permission failed.");
    expect(screen.getByText("delete")).toBeInTheDocument();

    fireEvent.change(within(question).getByLabelText("Note"), { target: { value: "  Ready  " } });
    fireEvent.click(within(question).getByRole("button", { name: "Submit" }));
    await waitFor(() =>
      expect(api.replyChatForm).toHaveBeenCalledWith("demo", "frm_1", {
        note: "Ready",
        flag: true,
      }),
    );
    await waitFor(() =>
      expect(screen.queryByRole("heading", { name: "Clarify action" })).not.toBeInTheDocument(),
    );

    const secondary = screen.getByRole("form", { name: "Secondary question" });
    fireEvent.click(within(secondary).getByRole("button", { name: "Dismiss" }));
    await waitFor(() => expect(api.cancelChatForm).toHaveBeenCalledWith("demo", "frm_2"));
    fireEvent.click(within(deleteCard).getByRole("button", { name: "Reject" }));
    await waitFor(() => expect(screen.queryByRole("complementary")).not.toBeInTheDocument());
  });

  it("links an existing session from onboarding before starting the stream", async () => {
    vi.mocked(api.getChatState)
      .mockResolvedValueOnce(chatState({ session: null }))
      .mockResolvedValue(chatState());
    vi.mocked(api.linkChatSession).mockResolvedValue(chatState());
    renderWithProviders(<ChatPage />);

    expect(await screen.findByRole("heading", { name: "Link a chat session" })).toBeInTheDocument();
    expect(await screen.findByText("Running session")).toBeInTheDocument();
    expect(streams).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: "Track Running session" }));
    await waitFor(() =>
      expect(api.linkChatSession).toHaveBeenCalledWith("demo", {
        mode: "existing",
        sessionId: "ses_existing",
      }),
    );
    expect(await screen.findByRole("form", { name: "Message composer" })).toBeInTheDocument();
    await waitFor(() => expect(streams).toHaveLength(1));
    expect(api.getChatState).toHaveBeenCalledTimes(2);
    expect(screen.getByText("Chat: Demo Crown")).toBeInTheDocument();
  });

  it("starts a new dedicated session and surfaces onboarding link errors", async () => {
    vi.mocked(api.getChatState)
      .mockResolvedValueOnce(chatState({ session: null }))
      .mockResolvedValue(chatState());
    vi.mocked(api.listChatSessions).mockResolvedValue({ sessions: [], nextCursor: null });
    vi.mocked(api.linkChatSession)
      .mockRejectedValueOnce(new Error("Could not link session."))
      .mockResolvedValueOnce(chatState());
    renderWithProviders(<ChatPage />);

    expect(await screen.findByText("No OpenCode sessions found")).toBeInTheDocument();
    const startNew = screen.getByRole("button", { name: "Start a new dedicated chat" });
    fireEvent.click(startNew);
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not link session.");
    expect(screen.getByRole("heading", { name: "Link a chat session" })).toBeInTheDocument();
    expect(streams).toHaveLength(0);

    fireEvent.click(startNew);
    await waitFor(() =>
      expect(api.linkChatSession).toHaveBeenLastCalledWith("demo", { mode: "new" }),
    );
    expect(await screen.findByRole("form", { name: "Message composer" })).toBeInTheDocument();
    await waitFor(() => expect(streams).toHaveLength(1));
  });

  it("shows session details and changes the linked session without duplicating streams", async () => {
    vi.mocked(api.getChatState).mockResolvedValueOnce(
      chatState({
        session: { id: "ses_1", title: null, agent: null, model: null },
      }),
    );
    renderWithProviders(<ChatPage />);
    expect(await screen.findByRole("form", { name: "Message composer" })).toBeInTheDocument();
    await waitFor(() => expect(streams).toHaveLength(1));
    expect(screen.getByText("Untitled session")).toBeInTheDocument();
    expect(screen.getByText("Unknown · Unknown")).toBeInTheDocument();

    vi.mocked(api.listChatSessions).mockResolvedValue({
      sessions: [
        {
          id: "ses_1",
          title: null,
          agent: null,
          model: null,
          createdAt: 1,
          updatedAt: Date.UTC(2026, 0, 2),
          directory: null,
          running: false,
          linkedCampaign: { slug: "demo", name: "Demo Crown" },
        },
        {
          id: "ses_other",
          title: "Other run",
          agent: "roleplay",
          model: { providerID: "p", id: "m" },
          createdAt: 1,
          updatedAt: Date.UTC(2026, 0, 2),
          directory: "/campaigns",
          running: false,
          linkedCampaign: null,
        },
      ],
      nextCursor: null,
    });
    const linkedOther = chatState({
      session: {
        id: "ses_other",
        title: "Other run",
        agent: "roleplay",
        model: { providerID: "p", id: "m" },
      },
    });
    vi.mocked(api.getChatState).mockResolvedValue(linkedOther);
    vi.mocked(api.linkChatSession).mockResolvedValue(linkedOther);

    fireEvent.click(screen.getByRole("button", { name: "Change session" }));
    expect(
      await screen.findByRole("heading", { name: "Choose an OpenCode session" }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        "Choose another session to follow in this campaign. The previous OpenCode session is not modified.",
      ),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(
      screen.queryByRole("heading", { name: "Choose an OpenCode session" }),
    ).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Change session" }));
    expect(await screen.findByText("Other run")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Track Other run" }));
    await waitFor(() =>
      expect(api.linkChatSession).toHaveBeenCalledWith("demo", {
        mode: "existing",
        sessionId: "ses_other",
      }),
    );
    await waitFor(() => expect(streams).toHaveLength(2));
    expect(streams[0]?.signal.aborted).toBe(true);
    expect(screen.getByText("Other run")).toBeInTheDocument();
    expect(screen.getByText("roleplay · p/m")).toBeInTheDocument();

    const linkedNew = chatState({
      session: {
        id: "ses_new",
        title: "Chat: Demo Crown",
        agent: "roleplay",
        model: { providerID: "p", id: "m" },
      },
    });
    vi.mocked(api.getChatState).mockResolvedValue(linkedNew);
    vi.mocked(api.linkChatSession).mockResolvedValue(linkedNew);
    fireEvent.click(screen.getByRole("button", { name: "Change session" }));
    expect(await screen.findByText("Other run", { selector: "li p" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Start a new dedicated chat" }));
    await waitFor(() =>
      expect(api.linkChatSession).toHaveBeenLastCalledWith("demo", { mode: "new" }),
    );
    await waitFor(() => expect(streams).toHaveLength(3));
    expect(screen.getByText("Chat: Demo Crown")).toBeInTheDocument();
  });

  it("reconnects after stream failures, reloads snapshots and ignores late events", async () => {
    await renderLoaded();
    vi.useFakeTimers();
    const first = streams[0]!;

    await act(async () => {
      first.reject(new Error("stream dropped"));
      await Promise.resolve();
    });
    expect(api.getChatState).toHaveBeenCalledTimes(1);
    vi.mocked(api.getChatState).mockResolvedValue(
      chatState({
        messages: [{ id: "msg_u", role: "user", text: "Recovered", createdAt: 1 }],
      }),
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2_000);
    });
    expect(api.getChatState).toHaveBeenCalledTimes(2);
    expect(screen.getByText("Recovered")).toBeInTheDocument();
    expect(streams).toHaveLength(2);

    const second = streams[1]!;
    await act(async () => {
      second.resolve();
      await Promise.resolve();
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2_000);
    });
    expect(api.getChatState).toHaveBeenCalledTimes(3);
    expect(streams).toHaveLength(3);
  });

  it("stops updating after unmount during load, events and stream waits", async () => {
    const pendingState = deferred<ChatState>();
    vi.mocked(api.getChatState).mockReturnValueOnce(pendingState.promise);
    const firstView = renderWithProviders(<ChatPage />);
    firstView.unmount();
    await act(async () => {
      pendingState.resolve(chatState());
      await Promise.resolve();
    });
    expect(chatStream.openChatEventStream).not.toHaveBeenCalled();

    const rejectedState = deferred<ChatState>();
    vi.mocked(api.getChatState).mockReturnValueOnce(rejectedState.promise);
    const rejectedView = renderWithProviders(<ChatPage />);
    rejectedView.unmount();
    await act(async () => {
      rejectedState.reject(new Error("late failure"));
      await Promise.resolve();
    });

    vi.mocked(api.getChatState).mockResolvedValueOnce(chatState());
    const view = renderWithProviders(<ChatPage />);
    await screen.findByRole("form", { name: "Message composer" });
    await waitFor(() => expect(streams).toHaveLength(1));
    const handle = streams[0]!;
    view.unmount();
    await act(async () => {
      handle.onEvent({ type: "status", running: true });
      handle.resolve();
      await Promise.resolve();
    });

    vi.mocked(api.getChatState).mockResolvedValueOnce(chatState());
    const rejectView = renderWithProviders(<ChatPage />);
    await screen.findByRole("form", { name: "Message composer" });
    await waitFor(() => expect(streams).toHaveLength(2));
    const rejectHandle = streams[1]!;
    rejectView.unmount();
    await act(async () => {
      rejectHandle.reject(new Error("dropped after unmount"));
      await Promise.resolve();
    });

    vi.mocked(api.getChatState).mockResolvedValueOnce(chatState());
    const secondView = renderWithProviders(<ChatPage />);
    await screen.findByRole("form", { name: "Message composer" });
    await waitFor(() => expect(streams).toHaveLength(3));
    const secondHandle = streams[2]!;
    vi.useFakeTimers();
    const callsBeforeWait = vi.mocked(api.getChatState).mock.calls.length;
    await act(async () => {
      secondHandle.reject(new Error("dropped before wait"));
      await Promise.resolve();
    });
    secondView.unmount();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2_000);
    });
    expect(api.getChatState).toHaveBeenCalledTimes(callsBeforeWait);
    vi.useRealTimers();
  });
});
