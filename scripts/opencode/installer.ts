import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import {
  copyFile,
  mkdir,
  readFile,
  readlink,
  realpath,
  rename,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { applyEdits, modify, parse, printParseErrorCode, type ParseError } from "jsonc-parser";

export const ROLEPLAY_SERVER_NAME = "roleplay";
export const ROLEPLAY_PLUGIN_PACKAGE = "./plugins/roleplay-enforcer";
export const ROLEPLAY_PLUGIN_DIR_NAME = "roleplay-enforcer";

export interface PermissionRule {
  action: string;
  resource: string;
  effect: "allow" | "ask" | "deny";
}

export const ROLEPLAY_PERMISSION_RULES: PermissionRule[] = [
  { action: "roleplay_*", resource: "*", effect: "deny" },
  { action: "opencode_list_mcp_resources", resource: ROLEPLAY_SERVER_NAME, effect: "deny" },
  { action: "opencode_read_mcp_resource", resource: `${ROLEPLAY_SERVER_NAME}:*`, effect: "deny" },
  { action: "skill", resource: "roleplay-import", effect: "deny" },
];

export interface ConfigPlan {
  text: string;
  changed: boolean;
  server: Record<string, unknown>;
  permissions: PermissionRule[];
}

export interface PlannedCopy {
  kind: "agent" | "skill" | "plugin";
  source: string;
  destination: string;
}

export interface InstallPlan {
  repoRoot: string;
  configDir: string;
  configFile: string;
  originalText: string;
  nextText: string;
  configChanged: boolean;
  copies: PlannedCopy[];
  removals: string[];
  withPlugin: boolean;
  uninstall: boolean;
}

export interface ApplyOptions {
  dryRun?: boolean;
  forceRunning?: boolean;
  isRunning?: () => boolean | Promise<boolean>;
  describeRunning?: () => string | Promise<string>;
  timestamp?: string;
}

export interface ApplyResult {
  written: string[];
  backups: string[];
  removed: string[];
}

type JsonObject = Record<string, unknown>;
const formattingOptions = { insertSpaces: true, tabSize: 2, eol: "\n" };
const PLUGIN_FILES = ["index.ts", "runtime.ts", "logic.ts", "package.json", "types.d.ts"] as const;

function asObject(value: unknown): JsonObject | undefined {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as JsonObject)
    : undefined;
}

function parseConfig(text: string): JsonObject {
  const errors: ParseError[] = [];
  const parsed = parse(text, errors, { allowTrailingComma: true });
  if (errors.length > 0) {
    const first = errors[0]!;
    throw new Error(
      `OpenCode config is invalid at offset ${first.offset}: ${printParseErrorCode(first.error)}`,
    );
  }
  const object = asObject(parsed);
  if (!object) throw new Error("OpenCode config must contain a JSON object.");
  return object;
}

function editConfig(text: string, path: (string | number)[], value: unknown): string {
  const edits = modify(text, path, value, { formattingOptions });
  return applyEdits(text, edits);
}

function isRoleplayPlugin(entry: unknown): boolean {
  if (typeof entry === "string") return entry === ROLEPLAY_PLUGIN_PACKAGE;
  return asObject(entry)?.package === ROLEPLAY_PLUGIN_PACKAGE;
}

function sameRule(left: unknown, right: PermissionRule): boolean {
  const record = asObject(left);
  return (
    record?.action === right.action &&
    record.resource === right.resource &&
    record.effect === right.effect
  );
}

function removePluginEntries(text: string, config: JsonObject): string {
  if (config.plugins !== undefined && !Array.isArray(config.plugins)) {
    throw new Error("The OpenCode config has a non-array plugins field.");
  }
  const plugins = Array.isArray(config.plugins) ? config.plugins : [];
  const filtered = plugins.filter((entry) => !isRoleplayPlugin(entry));
  if (filtered.length === plugins.length) return text;
  return editConfig(text, ["plugins"], filtered.length > 0 ? filtered : undefined);
}

function removePermissionRules(text: string, config: JsonObject): string {
  if (config.permissions !== undefined && !Array.isArray(config.permissions)) {
    throw new Error("The OpenCode config has a non-array permissions field.");
  }
  const permissions = Array.isArray(config.permissions) ? config.permissions : [];
  const indices: number[] = [];
  permissions.forEach((entry, index) => {
    if (ROLEPLAY_PERMISSION_RULES.some((rule) => sameRule(entry, rule))) indices.push(index);
  });
  for (const index of indices.reverse()) {
    text = editConfig(text, ["permissions", index], undefined);
  }
  if (indices.length > 0 && indices.length === permissions.length) {
    text = editConfig(text, ["permissions"], undefined);
  }
  return text;
}

function addPermissionRules(text: string, config: JsonObject): string {
  if (config.permissions !== undefined && !Array.isArray(config.permissions)) {
    throw new Error("The OpenCode config has a non-array permissions field.");
  }
  if (!Array.isArray(config.permissions)) {
    text = editConfig(text, ["permissions"], []);
  }
  const permissions = Array.isArray(config.permissions) ? [...config.permissions] : [];
  for (const rule of ROLEPLAY_PERMISSION_RULES) {
    if (permissions.some((entry) => sameRule(entry, rule))) continue;
    text = editConfig(text, ["permissions", permissions.length], rule);
    permissions.push(rule);
  }
  return text;
}

export interface RuntimeConfigOptions {
  nodePath?: string;
  mcpEntry?: string;
  runtimeEnv?: Record<string, string>;
}

export function planConfigUpdate(
  originalText: string,
  options: { repoRoot: string; uninstall?: boolean } & RuntimeConfigOptions,
): ConfigPlan {
  let text =
    originalText.trim().length > 0
      ? originalText
      : `${JSON.stringify({ $schema: "https://opencode.ai/config.json" }, null, 2)}\n`;
  let config = parseConfig(text);
  if (!config.$schema) {
    text = editConfig(text, ["$schema"], "https://opencode.ai/config.json");
    config = parseConfig(text);
  }

  text = removePluginEntries(text, config);
  config = parseConfig(text);

  const existingServer = asObject(asObject(asObject(config.mcp)?.servers)?.[ROLEPLAY_SERVER_NAME]);
  const server: JsonObject = {
    ...(existingServer ?? {}),
    type: "local",
    command: [
      options.nodePath ?? "node",
      options.mcpEntry ?? join(options.repoRoot, "packages", "mcp", "dist", "index.js"),
    ],
    cwd: options.repoRoot,
    codemode: false,
    environment: {
      ...(asObject(existingServer?.environment) ?? {}),
      LOG_LEVEL: "warn",
      ...(options.runtimeEnv ?? {}),
    },
  };
  for (const key of ["url", "headers", "oauth", "protocol", "pool", "disabled", "enabled"]) {
    delete server[key];
  }

  if (options.uninstall) {
    text = editConfig(text, ["mcp", "servers", ROLEPLAY_SERVER_NAME], undefined);
    config = parseConfig(text);
    text = removePermissionRules(text, config);
  } else {
    text = editConfig(text, ["mcp", "servers", ROLEPLAY_SERVER_NAME], server);
    config = parseConfig(text);
    text = addPermissionRules(text, config);
  }

  return {
    text,
    changed: text !== originalText,
    server,
    permissions: options.uninstall ? [] : ROLEPLAY_PERMISSION_RULES,
  };
}

export async function buildInstallPlan(
  input: {
    repoRoot: string;
    configDir: string;
    configFile?: string;
    configText?: string;
    withPlugin?: boolean;
    uninstall?: boolean;
  } & RuntimeConfigOptions,
): Promise<InstallPlan> {
  const configFile = input.configFile ?? resolveConfigFile(input.configDir);
  const originalText =
    input.configText !== undefined
      ? input.configText
      : existsSync(configFile)
        ? await readFile(configFile, "utf8")
        : "";
  const withPlugin = input.withPlugin === true;
  const uninstall = input.uninstall === true;
  const configPlan = planConfigUpdate(originalText, {
    repoRoot: input.repoRoot,
    uninstall,
    ...(input.nodePath !== undefined ? { nodePath: input.nodePath } : {}),
    ...(input.mcpEntry !== undefined ? { mcpEntry: input.mcpEntry } : {}),
    ...(input.runtimeEnv !== undefined ? { runtimeEnv: input.runtimeEnv } : {}),
  });

  const agentFile = join(input.configDir, "agents", "roleplay.md");
  const skillFile = join(input.configDir, "skills", "roleplay-import", "SKILL.md");
  const pluginDir = join(input.configDir, "plugins", ROLEPLAY_PLUGIN_DIR_NAME);

  const copies: PlannedCopy[] = [];
  if (!uninstall) {
    copies.push({
      kind: "agent",
      source: join(input.repoRoot, "integrations/opencode/agents/roleplay.md"),
      destination: agentFile,
    });
    copies.push({
      kind: "skill",
      source: join(input.repoRoot, "integrations/opencode/skills/roleplay-import/SKILL.md"),
      destination: skillFile,
    });
    if (withPlugin) {
      for (const file of PLUGIN_FILES) {
        copies.push({
          kind: "plugin",
          source: join(input.repoRoot, "integrations/opencode/plugins/roleplay-enforcer", file),
          destination: join(pluginDir, file),
        });
      }
    }
  }

  const removals: string[] = [];
  if (uninstall) {
    removals.push(agentFile, join(input.configDir, "skills", "roleplay-import"), pluginDir);
  } else if (!withPlugin) {
    // A stale auto-discovered plugin would otherwise load even when the plugin
    // is not enabled.
    removals.push(pluginDir);
  }

  return {
    repoRoot: input.repoRoot,
    configDir: input.configDir,
    configFile,
    originalText,
    nextText: configPlan.text,
    configChanged: configPlan.changed,
    copies,
    removals,
    withPlugin,
    uninstall,
  };
}

async function backupFile(
  path: string,
  timestamp: string,
  backups: string[],
): Promise<string | null> {
  if (!existsSync(path)) return null;
  const backup = `${path}.bak-${timestamp}`;
  await copyFile(path, backup);
  backups.push(backup);
  return backup;
}

/** Follow a config symlink so an atomic rename replaces the target, not the link. */
async function resolveWritePath(path: string): Promise<string> {
  try {
    return await realpath(path);
  } catch {
    try {
      return resolve(dirname(path), await readlink(path));
    } catch {
      return path;
    }
  }
}

async function existingMode(path: string, fallback: number): Promise<number> {
  try {
    return (await stat(path)).mode & 0o777;
  } catch {
    return fallback;
  }
}

export async function applyInstallPlan(
  plan: InstallPlan,
  options: ApplyOptions = {},
): Promise<ApplyResult> {
  const dryRun = options.dryRun === true;
  if (!dryRun && options.isRunning && (await options.isRunning()) && !options.forceRunning) {
    let message = OPENCODE_RUNNING_FALLBACK;
    if (options.describeRunning) {
      try {
        message = (await options.describeRunning()) || message;
      } catch {
        // Fall back to the generic message if the detailed check fails.
      }
    }
    throw new Error(message);
  }
  if (dryRun) return { written: [], backups: [], removed: [] };

  const timestamp =
    options.timestamp ?? new Date().toISOString().replace(/[-:T]/g, "").slice(0, 14);
  const written: string[] = [];
  const backups: string[] = [];
  const removed: string[] = [];
  const removedBackups: Array<{ original: string; backup: string }> = [];

  const writeConfig = async (): Promise<void> => {
    if (!plan.configChanged) return;
    await mkdir(plan.configDir, { recursive: true });
    await backupFile(plan.configFile, timestamp, backups);
    const target = await resolveWritePath(plan.configFile);
    const mode = await existingMode(target, 0o600);
    const temporary = `${target}.tmp-${process.pid}`;
    try {
      // wx prevents following a pre-created temporary symlink.
      await writeFile(temporary, plan.nextText, { encoding: "utf8", mode, flag: "wx" });
      await rename(temporary, target);
      written.push(plan.configFile);
    } catch (error) {
      await rm(temporary, { force: true });
      throw error;
    }
  };

  const created: string[] = [];
  const replaced: Array<{ destination: string; backup: string }> = [];
  const copyFiles = async (): Promise<void> => {
    for (const copy of plan.copies) {
      const content = await readFile(copy.source, "utf8");
      if (existsSync(copy.destination)) {
        const current = await readFile(copy.destination, "utf8");
        if (current === content) continue;
        await backupFile(copy.destination, timestamp, backups);
        replaced.push({
          destination: copy.destination,
          backup: `${copy.destination}.bak-${timestamp}`,
        });
      } else {
        created.push(copy.destination);
      }
      await mkdir(dirname(copy.destination), { recursive: true });
      const mode = await existingMode(copy.destination, 0o644);
      await writeFile(copy.destination, content, { encoding: "utf8", mode });
      written.push(copy.destination);
    }
  };

  const removeStale = async (): Promise<void> => {
    for (const path of plan.removals) {
      if (existsSync(path)) {
        const backup = `${path}.removed-${timestamp}-${process.pid}-${Math.random()
          .toString(36)
          .slice(2, 8)}`;
        await mkdir(dirname(path), { recursive: true });
        await rename(path, backup);
        removedBackups.push({ original: path, backup });
      }
      removed.push(path);
    }
  };

  const rollbackCopies = async (): Promise<void> => {
    for (const path of created) await rm(path, { force: true });
    for (const entry of replaced) await copyFile(entry.backup, entry.destination);
  };

  const restoreRemovals = async (): Promise<void> => {
    for (const entry of removedBackups.reverse()) {
      await rm(entry.original, { recursive: true, force: true });
      await mkdir(dirname(entry.original), { recursive: true });
      await rename(entry.backup, entry.original);
    }
  };

  const discardRemovalBackups = async (): Promise<void> => {
    for (const entry of removedBackups) {
      try {
        await rm(entry.backup, { recursive: true, force: true });
      } catch {
        // A leftover backup is safer than failing an otherwise applied install.
      }
    }
  };

  try {
    if (plan.uninstall) {
      await writeConfig();
      await removeStale();
    } else {
      await removeStale();
      await copyFiles();
      await writeConfig();
    }
  } catch (error) {
    try {
      await rollbackCopies();
    } finally {
      await restoreRemovals();
    }
    throw error;
  }
  await discardRemovalBackups();

  return { written, backups, removed };
}

export function resolveConfigFile(configDir: string): string {
  const jsonc = join(configDir, "opencode.jsonc");
  const json = join(configDir, "opencode.json");
  if (existsSync(jsonc)) return jsonc;
  if (existsSync(json)) return json;
  return jsonc;
}

// TODO(agents): add detection and setup for Claude Code, Codex CLI, Cursor and Windsurf.
export function detectConfigDir(env: NodeJS.ProcessEnv = process.env): string {
  if (env.OPENCODE_CONFIG_DIR) return resolve(env.OPENCODE_CONFIG_DIR);
  const home = env.HOME ?? homedir();
  if (env.XDG_CONFIG_HOME) return join(env.XDG_CONFIG_HOME, "opencode");
  if (process.platform === "darwin") {
    return join(home, "Library", "Application Support", "opencode");
  }
  if (process.platform === "win32") {
    return join(env.APPDATA ?? join(home, "AppData", "Roaming"), "opencode");
  }
  return join(home, ".config", "opencode");
}

export function resolveStateDir(env: NodeJS.ProcessEnv = process.env): string {
  if (env.OPENCODE_STATE_DIR) return resolve(env.OPENCODE_STATE_DIR);
  const home = env.HOME ?? homedir();
  if (env.XDG_STATE_HOME) return join(env.XDG_STATE_HOME, "opencode");
  if (process.platform === "darwin") {
    return join(home, "Library", "Application Support", "opencode", "state");
  }
  if (process.platform === "win32") {
    return join(env.LOCALAPPDATA ?? join(home, "AppData", "Local"), "opencode", "state");
  }
  return join(home, ".local", "state", "opencode");
}

/** Snapshot of an OS process used to tell an OpenCode service from a stale PID. */
export interface ProcessInfo {
  pid: number;
  ppid: number;
  command: string;
  zombie?: boolean;
}

export type OpenCodeRunningReason =
  "stopped" | "service" | "tui" | "stale" | "unverified" | "inside-opencode";

export interface OpenCodeRunningInfo {
  running: boolean;
  reason: OpenCodeRunningReason;
  pid?: number;
  tuiPid?: number;
  insideOpenCodePid?: number;
}

export interface OpenCodeRunningOptions {
  stateDir?: string;
  isPidRunning?: (pid: number) => boolean;
  readProcess?: (pid: number) => ProcessInfo | undefined;
  selfPid?: number;
}

export const OPENCODE_RUNNING_FALLBACK =
  "OpenCode is running. Quit every OpenCode window, then retry with --apply, or pass --force-running.";

// Matches `opencode`, `/usr/bin/opencode`, `node .../opencode.js`,
// `node .../@opencode-ai/cli` and channel binaries such as `opencode-beta`.
const OPENCODE_COMMAND = /(^|[/\\@])opencode(?:[-.][a-z0-9]+)*($|[/\\])/i;

const OPENCODE_CLI_SUBCOMMAND =
  /\b(?:serve|service|debug|mcp|plugin|models|stats|session|api|auth|login|logout|pair|machine|reload|upgrade|uninstall|daemon|run)\b/i;

function isOpenCodeCommand(command: string): boolean {
  return command
    .trim()
    .split(/\s+/)
    .slice(0, 4)
    .some((token) => OPENCODE_COMMAND.test(token));
}

function isOpenCodeServiceCommand(command: string): boolean {
  return isOpenCodeCommand(command) && /\bserve\b/.test(command) && /--service\b/.test(command);
}

function isOpenCodeTuiCommand(command: string): boolean {
  return (
    isOpenCodeCommand(command) &&
    !isOpenCodeServiceCommand(command) &&
    !OPENCODE_CLI_SUBCOMMAND.test(command)
  );
}

function defaultPidCheck(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    // EPERM means the process exists but is owned by another user.
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
}

function readProcProcess(pid: number): ProcessInfo | undefined {
  try {
    const stat = readFileSync(`/proc/${pid}/stat`, "utf8");
    const close = stat.lastIndexOf(")");
    if (close < 0) return undefined;
    const fields = stat
      .slice(close + 1)
      .trim()
      .split(/\s+/);
    const state = fields[0];
    const ppid = Number(fields[1]);
    if (!state || !Number.isInteger(ppid) || ppid < 0) return undefined;
    let command = "";
    try {
      command = readFileSync(`/proc/${pid}/cmdline`, "utf8").split("\0").filter(Boolean).join(" ");
    } catch {
      // The process may exit between reading stat and cmdline.
    }
    if (command.length === 0) {
      const open = stat.indexOf("(");
      if (open >= 0) command = `[${stat.slice(open + 1, close)}]`;
    }
    return { pid, ppid, command, zombie: state === "Z" };
  } catch {
    return undefined;
  }
}

function readPsProcess(pid: number): ProcessInfo | undefined {
  try {
    const output = execFileSync("ps", ["-p", String(pid), "-o", "ppid=,stat=,command="], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    });
    const [ppidText, stat, ...commandParts] = output.trim().split(/\s+/);
    const ppid = Number(ppidText);
    const command = commandParts.join(" ");
    if (!Number.isInteger(ppid) || ppid < 0 || !stat || command.length === 0) return undefined;
    return { pid, ppid, command, zombie: stat.startsWith("Z") };
  } catch {
    return undefined;
  }
}

function defaultReadProcess(pid: number): ProcessInfo | undefined {
  if (process.platform === "linux") return readProcProcess(pid);
  if (process.platform === "win32") return undefined;
  return readPsProcess(pid);
}

function findOpenCodeAncestor(
  startPid: number,
  readProcess: (pid: number) => ProcessInfo | undefined,
): number | undefined {
  const seen = new Set<number>();
  let pid = startPid;
  for (let depth = 0; depth < 12; depth += 1) {
    if (pid <= 0 || seen.has(pid)) return undefined;
    seen.add(pid);
    const current = readProcess(pid);
    if (!current || current.ppid <= 0 || current.ppid === pid) return undefined;
    const parent = readProcess(current.ppid);
    if (!parent || parent.zombie) return undefined;
    if (isOpenCodeServiceCommand(parent.command) || isOpenCodeTuiCommand(parent.command)) {
      return parent.pid;
    }
    pid = parent.pid;
  }
  return undefined;
}

function findTuiParent(
  service: ProcessInfo,
  readProcess: (pid: number) => ProcessInfo | undefined,
): ProcessInfo | undefined {
  if (service.ppid <= 0 || service.ppid === service.pid) return undefined;
  const parent = readProcess(service.ppid);
  if (!parent || parent.zombie) return undefined;
  return isOpenCodeTuiCommand(parent.command) ? parent : undefined;
}

function insideOpenCode(
  selfPid: number | undefined,
  readProcess: (pid: number) => ProcessInfo | undefined,
): number | undefined {
  return selfPid === undefined ? undefined : findOpenCodeAncestor(selfPid, readProcess);
}

/**
 * Inspect the OpenCode service state file and confirm the PID really belongs to
 * an OpenCode background service. A still-open TUI is reported separately from
 * a detached service; stale, zombie and unrelated PIDs are not treated as
 * running.
 */
export function inspectOpenCodeRunning(options: OpenCodeRunningOptions = {}): OpenCodeRunningInfo {
  const readProcess = options.readProcess ?? defaultReadProcess;
  const inside = insideOpenCode(options.selfPid, readProcess);
  const insideInfo: Pick<OpenCodeRunningInfo, "insideOpenCodePid"> = inside
    ? { insideOpenCodePid: inside }
    : {};

  const stateFile = join(options.stateDir ?? resolveStateDir(), "service.json");
  if (!existsSync(stateFile)) {
    return inside
      ? { running: true, reason: "inside-opencode", ...insideInfo }
      : { running: false, reason: "stopped" };
  }

  let state: { pid?: unknown } | undefined;
  try {
    const parsed: unknown = JSON.parse(readFileSync(stateFile, "utf8"));
    if (typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)) {
      state = parsed as { pid?: unknown };
    }
  } catch {
    // Fall through to the stopped/inside result below.
  }
  if (!state || typeof state.pid !== "number" || !Number.isInteger(state.pid) || state.pid <= 0) {
    return inside
      ? { running: true, reason: "inside-opencode", ...insideInfo }
      : { running: false, reason: "stopped" };
  }

  const pid = state.pid;
  const isPidRunning = options.isPidRunning ?? defaultPidCheck;
  if (!isPidRunning(pid)) {
    return inside
      ? { running: true, reason: "inside-opencode", pid, ...insideInfo }
      : { running: false, reason: "stale", pid };
  }

  const processInfo = readProcess(pid);
  if (processInfo?.zombie || (processInfo && !isOpenCodeServiceCommand(processInfo.command))) {
    return inside
      ? { running: true, reason: "inside-opencode", pid, ...insideInfo }
      : { running: false, reason: "stale", pid };
  }
  if (!processInfo) {
    // The process may have exited between the PID check and the inspection.
    if (!isPidRunning(pid)) {
      return inside
        ? { running: true, reason: "inside-opencode", pid, ...insideInfo }
        : { running: false, reason: "stale", pid };
    }
    // The state file points at a live PID we cannot inspect (for example an
    // unsupported platform). Block conservatively instead of assuming it is safe.
    return { running: true, reason: "unverified", pid, ...insideInfo };
  }

  const tui = findTuiParent(processInfo, readProcess);
  return {
    running: true,
    reason: tui ? "tui" : "service",
    pid,
    ...(tui ? { tuiPid: tui.pid } : {}),
    ...insideInfo,
  };
}

export function formatOpenCodeRunningError(info: OpenCodeRunningInfo): string {
  const insideNote = info.insideOpenCodePid
    ? ` This installer is running inside OpenCode (PID ${info.insideOpenCodePid}); run it from a separate terminal.`
    : "";
  switch (info.reason) {
    case "tui":
      return `OpenCode is running: the TUI (PID ${info.tuiPid}) is still open and restarted the background service (PID ${info.pid}). Quit every OpenCode window — \`opencode service stop\` alone is not enough because an open TUI starts the service again — then retry, or pass --force-running.${insideNote}`;
    case "inside-opencode":
      return `This installer is running inside OpenCode (PID ${info.insideOpenCodePid}). Quit OpenCode and run the installer from a separate terminal, or pass --force-running.`;
    case "unverified":
      return `OpenCode may be running: PID ${info.pid} is alive but could not be identified as an OpenCode service. Quit OpenCode and retry, or pass --force-running.${insideNote}`;
    case "service":
      return `The OpenCode background service is running (PID ${info.pid}). Run \`opencode service stop\`, then retry, or pass --force-running.${insideNote}`;
    default:
      return OPENCODE_RUNNING_FALLBACK;
  }
}

export function isOpenCodeRunning(options: OpenCodeRunningOptions = {}): boolean {
  return inspectOpenCodeRunning(options).running;
}

export function resolveConfigDir(configDir?: string): string {
  return configDir ? resolve(configDir) : detectConfigDir();
}
