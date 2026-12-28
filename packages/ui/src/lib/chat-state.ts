import type { ChatEvent, ChatMessage, ChatState, ChatTool } from "@roleplay/contracts";

export interface ChatViewState {
  session: ChatState["session"];
  messages: ChatMessage[];
  permissions: ChatState["permissions"];
  forms: ChatState["forms"];
  running: boolean;
  truncated: string[];
  liveTools: ChatTool[];
}

export function chatViewState(state: ChatState): ChatViewState {
  return {
    session: state.session,
    messages: state.messages,
    permissions: state.permissions,
    forms: state.forms,
    running: state.running,
    truncated: state.truncated ?? [],
    liveTools: [],
  };
}

export function mergeChatSnapshot(current: ChatViewState, snapshot: ChatState): ChatViewState {
  const next = chatViewState(snapshot);
  const currentById = new Map(current.messages.map((message) => [message.id, message]));
  const messages = next.messages.map((message) => {
    const existing = currentById.get(message.id);
    if (
      existing &&
      existing.role === "assistant" &&
      message.role === "assistant" &&
      existing.text.length > message.text.length &&
      existing.text.startsWith(message.text)
    ) {
      return { ...message, text: existing.text };
    }
    return message;
  });
  const snapshotUserTexts = new Set(
    next.messages
      .filter((message) => message.role === "user")
      .map((message) => message.text.trim()),
  );
  for (const message of current.messages) {
    if (message.id.startsWith("pending:") && !snapshotUserTexts.has(message.text.trim())) {
      messages.push(message);
    }
  }
  if (snapshot.running) {
    const last = current.messages.at(-1);
    if (
      last &&
      last.role === "assistant" &&
      !last.id.startsWith("pending:") &&
      !next.messages.some((message) => message.id === last.id)
    ) {
      messages.push(last);
    }
  }
  return {
    ...next,
    messages,
    liveTools: snapshot.running ? current.liveTools : [],
  };
}

function appendAssistantDelta(
  messages: ChatMessage[],
  messageId: string,
  delta: string,
): ChatMessage[] {
  const index = messages.findIndex((message) => message.id === messageId);
  if (index === -1) {
    const message: ChatMessage = {
      id: messageId,
      role: "assistant",
      text: delta,
      createdAt: Date.now(),
    };
    return [...messages, message];
  }
  return messages.map((message, position) =>
    position === index
      ? { ...message, role: "assistant", text: `${message.text}${delta}` }
      : message,
  );
}

function upsertTool(tools: ChatTool[], event: Extract<ChatEvent, { type: "tool" }>): ChatTool[] {
  const index = tools.findIndex((tool) => tool.id === event.id);
  if (index === -1) {
    return [...tools, { id: event.id, name: event.name ?? "Tool", status: event.status }];
  }
  return tools.map((tool, position) =>
    position === index
      ? { ...tool, ...(event.name === undefined ? {} : { name: event.name }), status: event.status }
      : tool,
  );
}

export function applyChatEvent(current: ChatViewState, event: ChatEvent): ChatViewState {
  switch (event.type) {
    case "status":
      return { ...current, running: event.running, liveTools: [] };
    case "text":
      return {
        ...current,
        messages: appendAssistantDelta(current.messages, event.messageId, event.delta),
      };
    case "tool":
      return { ...current, liveTools: upsertTool(current.liveTools, event) };
    case "permission": {
      const exists = current.permissions.some((entry) => entry.id === event.permission.id);
      return {
        ...current,
        permissions: exists
          ? current.permissions.map((entry) =>
              entry.id === event.permission.id ? event.permission : entry,
            )
          : [...current.permissions, event.permission],
      };
    }
    case "permission_replied":
      return {
        ...current,
        permissions: current.permissions.filter((entry) => entry.id !== event.requestId),
      };
    case "form": {
      const exists = current.forms.some((entry) => entry.id === event.form.id);
      return {
        ...current,
        forms: exists
          ? current.forms.map((entry) => (entry.id === event.form.id ? event.form : entry))
          : [...current.forms, event.form],
      };
    }
    case "form_settled":
      return { ...current, forms: current.forms.filter((entry) => entry.id !== event.formId) };
  }
}
