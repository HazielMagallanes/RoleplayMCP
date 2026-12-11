export type AnyRecord = Record<string, unknown>;

export interface ToolPart {
  name: string;
  input: unknown;
  messageID?: string;
  text: string;
}

export const STATE_TOOL_HINTS = [
  "campaign_create",
  "campaign_update",
  "campaign_set_theme",
  "stats_define",
  "stats_set",
  "stats_adjust",
  "event_record",
  "item_create",
  "item_update",
  "inventory_add",
  "inventory_remove",
  "skill_create",
  "skill_update",
  "skill_assign",
  "skill_adjust",
  "character_create",
  "character_update",
  "relationship_set",
  "faction_create",
  "faction_update",
  "faction_member_set",
  "faction_relation_set",
  "faction_reputation_set",
  "world_set_section",
  "world_time_set",
  "image_attach",
  "image_remove",
];

function asRecord(value: unknown): AnyRecord | undefined {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as AnyRecord)
    : undefined;
}

export function stringify(value: unknown): string {
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

export function collectToolParts(messages: unknown[]): ToolPart[] {
  const tools: ToolPart[] = [];
  const walk = (value: unknown, messageID?: string): void => {
    if (Array.isArray(value)) {
      value.forEach((entry) => walk(entry, messageID));
      return;
    }
    const record = asRecord(value);
    if (!record) return;
    const nextMessageID =
      typeof record.id === "string" && record.type !== "tool" ? record.id : messageID;
    if (record.type === "tool" && typeof record.name === "string") {
      const state = asRecord(record.state);
      const input = state?.input ?? record.input;
      tools.push({
        name: record.name,
        input,
        ...(nextMessageID ? { messageID: nextMessageID } : {}),
        text: stringify(input ?? record.name),
      });
      return;
    }
    for (const child of Object.values(record)) walk(child, nextMessageID);
  };
  for (const message of messages) {
    const record = asRecord(message);
    const info = asRecord(record?.info);
    const id =
      typeof info?.id === "string"
        ? info.id
        : typeof record?.id === "string"
          ? record.id
          : undefined;
    walk(message, id);
  }
  return tools;
}

function messageRole(message: unknown): string | undefined {
  const record = asRecord(message);
  const info = asRecord(record?.info);
  const role = info?.role ?? record?.role ?? record?.type;
  return typeof role === "string" ? role : undefined;
}

export function lastUserIndex(messages: unknown[]): number {
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    if (messageRole(messages[index]) === "user") return index;
  }
  return -1;
}

export function messageIDAt(messages: unknown[], index: number): string | undefined {
  const record = asRecord(messages[index]);
  const info = asRecord(record?.info);
  const id = info?.id ?? record?.id;
  return typeof id === "string" ? id : undefined;
}

export interface TurnAnalysis {
  assistantMessageID?: string;
  isRoleplay: boolean;
  hasCommit: boolean;
  changedState: boolean;
  dirty: boolean;
}

export function analyzeTurn(
  messages: unknown[],
  options: { prefix: string; mode: "remind" | "strict"; active: boolean },
): TurnAnalysis {
  const userIndex = lastUserIndex(messages);
  const turnMessages = userIndex >= 0 ? messages.slice(userIndex + 1) : messages;
  const assistantMessageID = messageIDAt(messages, messages.length - 1);
  const tools = collectToolParts(turnMessages);
  const text = tools.map((tool) => `${tool.name} ${tool.text}`).join("\n");
  const isRoleplay =
    options.active ||
    text.includes(options.prefix) ||
    text.includes("turn_commit") ||
    text.includes("campaign_context");
  const hasCommit =
    text.includes("turn_commit") || tools.some((tool) => tool.name.endsWith("turn_commit"));
  const changedState = STATE_TOOL_HINTS.some(
    (hint) => text.includes(hint) || tools.some((tool) => tool.name.includes(hint)),
  );
  return {
    ...(assistantMessageID ? { assistantMessageID } : {}),
    isRoleplay,
    hasCommit,
    changedState,
    dirty: isRoleplay && !hasCommit && (options.mode === "strict" || changedState),
  };
}
