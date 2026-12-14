export type AnyRecord = Record<string, unknown>;

export interface ToolPart {
  name: string;
  input: unknown;
  messageID?: string;
}

export const DEFAULT_AGENT_NAME = "roleplay";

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

const CODE_MODE_TOOLS = new Set(["execute", "codemode", "code_mode"]);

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

export function normalizeAgentName(value: unknown): string {
  const raw = typeof value === "string" ? value.trim().toLowerCase() : "";
  if (!raw) return DEFAULT_AGENT_NAME;
  return raw.endsWith(".md") ? raw.slice(0, -3) : raw;
}

function messageAgent(message: unknown): string | undefined {
  const record = asRecord(message);
  const info = asRecord(record?.info);
  const agent = info?.agent ?? record?.agent ?? info?.mode ?? record?.mode;
  return typeof agent === "string" && agent.trim() ? normalizeAgentName(agent) : undefined;
}

export function latestAgent(messages: unknown[]): string | undefined {
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const agent = messageAgent(messages[index]);
    if (agent) return agent;
  }
  return undefined;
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

function isRoleplayToolName(name: string, prefix: string): boolean {
  const normalized = name.trim().toLowerCase();
  const requested = prefix.trim().toLowerCase();
  if (!requested) return false;
  if (normalized.startsWith(requested)) return true;
  const server = requested.replace(/_+$/, "");
  return server.length > 0 && normalized.startsWith(`mcp__${server}__`);
}

function shortToolName(name: string, prefix: string): string {
  const normalized = name.trim().toLowerCase();
  const requested = prefix.trim().toLowerCase();
  if (requested && normalized.startsWith(requested)) {
    return normalized.slice(requested.length);
  }
  const server = requested.replace(/_+$/, "");
  const mcpPrefix = `mcp__${server}__`;
  if (server.length > 0 && normalized.startsWith(mcpPrefix)) {
    return normalized.slice(mcpPrefix.length);
  }
  return normalized;
}

export interface TurnAnalysis {
  assistantMessageID?: string;
  agent?: string;
  isRoleplay: boolean;
  hasCommit: boolean;
  changedState: boolean;
  dirty: boolean;
}

export function analyzeTurn(
  messages: unknown[],
  options: {
    prefix: string;
    mode: "remind" | "strict";
    active: boolean;
    agentName?: string;
  },
): TurnAnalysis {
  const userIndex = lastUserIndex(messages);
  const turnMessages = userIndex >= 0 ? messages.slice(userIndex + 1) : messages;
  const assistantMessageID = messageIDAt(messages, messages.length - 1);
  const agent = latestAgent(messages);
  const expectedAgent = normalizeAgentName(options.agentName);
  const agentIsRoleplay = agent === expectedAgent;

  // A known non-roleplay agent (build, plan, general, ...) must never be
  // classified from tool inputs. This was the source of false reminders when a
  // coding session read or wrote files containing roleplay/audit text.
  if (agent !== undefined && !agentIsRoleplay) {
    return {
      ...(assistantMessageID ? { assistantMessageID } : {}),
      agent,
      isRoleplay: false,
      hasCommit: false,
      changedState: false,
      dirty: false,
    };
  }

  const tools = collectToolParts(turnMessages);
  const roleplayTools = tools.filter((tool) => isRoleplayToolName(tool.name, options.prefix));
  const roleplayToolNames = roleplayTools.map((tool) => shortToolName(tool.name, options.prefix));

  // Code Mode is only inspected for a known Roleplay agent; scanning arbitrary
  // execute inputs in Build sessions reintroduces the same false positives.
  const codeModeText = agentIsRoleplay
    ? tools
        .filter((tool) => CODE_MODE_TOOLS.has(tool.name.trim().toLowerCase()))
        .map((tool) => stringify(tool.input ?? ""))
        .join("\n")
    : "";
  const codeModeRoleplay =
    codeModeText.includes("tools.roleplay.") || codeModeText.includes("roleplay_");
  const codeModeHasCommit = codeModeRoleplay && /\bturn_commit\b/.test(codeModeText);
  const codeModeChangedState =
    codeModeRoleplay && STATE_TOOL_HINTS.some((hint) => codeModeText.includes(hint));

  const isRoleplay =
    agentIsRoleplay || options.active || roleplayTools.length > 0 || codeModeRoleplay;
  const hasCommit = roleplayToolNames.includes("turn_commit") || codeModeHasCommit;
  const changedState =
    roleplayToolNames.some((name) => STATE_TOOL_HINTS.includes(name)) || codeModeChangedState;

  return {
    ...(assistantMessageID ? { assistantMessageID } : {}),
    ...(agent ? { agent } : {}),
    isRoleplay,
    hasCommit,
    changedState,
    dirty: isRoleplay && !hasCommit && (options.mode === "strict" || changedState),
  };
}
