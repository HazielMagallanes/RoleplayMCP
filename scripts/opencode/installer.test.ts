import { afterEach, describe, expect, it } from "vitest";
import { lstat, mkdir, mkdtemp, readFile, rm, stat, symlink, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { parse } from "jsonc-parser";
import {
  OPENCODE_RUNNING_FALLBACK,
  applyInstallPlan,
  buildInstallPlan,
  detectConfigDir,
  formatOpenCodeRunningError,
  inspectOpenCodeRunning,
  isOpenCodeRunning,
  planConfigUpdate,
  resolveConfigDir,
  resolveConfigFile,
  resolveStateDir,
  ROLEPLAY_PLUGIN_PACKAGE,
} from "./installer.js";
import type { ProcessInfo } from "./installer.js";

const repoRoot = process.cwd();
const tempDirs: string[] = [];
const SERVICE_COMMAND = "/usr/bin/opencode serve --service";
const TUI_COMMAND = "opencode -c";

function processInfo(pid: number, ppid: number, command: string, zombie = false): ProcessInfo {
  return { pid, ppid, command, zombie };
}

async function tempConfigDir(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "roleplay-opencode-"));
  tempDirs.push(dir);
  return dir;
}

function configWith(overrides: Record<string, unknown> = {}): string {
  return `// keep this comment
{
  "$schema": "https://opencode.ai/config.json",
  "mcp": {
    "servers": {
      "existing": {
        "type": "local",
        "command": ["node", "existing.js"]
      }
    }
  },
  "permissions": [
    { "action": "shell", "resource": "*", "effect": "ask" }
  ],
  "plugins": [
    { "package": "existing-plugin", "options": { "x": true } }
  ]${Object.keys(overrides).length ? `,\n  ${JSON.stringify(overrides).slice(1, -1)}` : ""}
}
`;
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

describe("OpenCode roleplay agent permissions", () => {
  it("scopes filesystem reads and gates network access", async () => {
    const text = await readFile(join(repoRoot, "integrations/opencode/agents/roleplay.md"), "utf8");
    expect(text).toContain('resource: "data/imports/**"');
    expect(text).toMatch(/action: "read"[\s\S]*?resource: "\*"[\s\S]*?effect: ask/);
    expect(text).toMatch(/action: "webfetch"[\s\S]*?effect: ask/);
    expect(text).toMatch(/action: "websearch"[\s\S]*?effect: ask/);
    expect(text).toMatch(/action: "roleplay_image_attach"[\s\S]*?effect: ask/);
    expect(text).toMatch(/action: "roleplay_image_remove"[\s\S]*?effect: ask/);
  });
});

describe("OpenCode roleplay config planning", () => {
  it("adds the local MCP server and deny rules to an empty config", () => {
    const plan = planConfigUpdate("", { repoRoot });
    const config = parse(plan.text);

    expect(config.mcp.servers.roleplay).toMatchObject({
      type: "local",
      command: ["node", join(repoRoot, "packages", "mcp", "dist", "index.js")],
      cwd: repoRoot,
      codemode: false,
    });
    expect(config.permissions).toHaveLength(4);
    expect(config.permissions).toContainEqual({
      action: "roleplay_*",
      resource: "*",
      effect: "deny",
    });
    expect(plan.changed).toBe(true);
  });

  it("preserves comments, existing servers, plugins and permissions", () => {
    const plan = planConfigUpdate(configWith(), { repoRoot });
    const config = parse(plan.text);

    expect(plan.text).toContain("// keep this comment");
    expect(config.mcp.servers.existing.command).toEqual(["node", "existing.js"]);
    expect(config.plugins).toContainEqual({
      package: "existing-plugin",
      options: { x: true },
    });
    expect(config.permissions).toContainEqual({
      action: "shell",
      resource: "*",
      effect: "ask",
    });
    expect(config.permissions).toHaveLength(5);
  });

  it("is idempotent", () => {
    const first = planConfigUpdate("", { repoRoot });
    const second = planConfigUpdate(first.text, { repoRoot });
    expect(second.text).toBe(first.text);
    expect(second.changed).toBe(false);
  });

  it("removes a stale roleplay plugin config entry without adding a new one", () => {
    const original = `{
  "$schema": "https://opencode.ai/config.json",
  "plugins": [
    { "package": "existing-plugin" },
    { "package": "${ROLEPLAY_PLUGIN_PACKAGE}" }
  ]
}`;
    const plan = planConfigUpdate(original, { repoRoot });
    const config = parse(plan.text);
    expect(config.plugins).toEqual([{ package: "existing-plugin" }]);
  });

  it("does not add a plugin config entry (the plugin is auto-discovered)", () => {
    const plan = planConfigUpdate("", { repoRoot });
    const config = parse(plan.text);
    expect(config.plugins).toBeUndefined();
  });

  it("rejects malformed JSONC instead of writing a corrupt config", () => {
    expect(() => planConfigUpdate('{ "mcp": { "servers": { "x": 1,, } }', { repoRoot })).toThrow(
      /config is invalid/i,
    );
  });

  it("accepts trailing commas in JSONC", () => {
    const plan = planConfigUpdate(
      '{ "$schema": "https://opencode.ai/config.json", "permissions": [], }',
      { repoRoot },
    );
    expect(parse(plan.text).mcp.servers.roleplay).toBeDefined();
  });

  it("removes the MCP server, rules and roleplay plugin entry on uninstall", () => {
    const installed = planConfigUpdate("", { repoRoot }).text;
    const plan = planConfigUpdate(installed, { repoRoot, uninstall: true });
    const config = parse(plan.text);
    expect(config.mcp.servers.roleplay).toBeUndefined();
    expect(config.permissions).toBeUndefined();
    expect(config.plugins).toBeUndefined();
  });
});

describe("OpenCode roleplay file planning", () => {
  it("installs agent and skill files without the enforcer by default", async () => {
    const configDir = await tempConfigDir();
    const plan = await buildInstallPlan({
      repoRoot,
      configDir,
      configText: "",
      withPlugin: false,
    });

    expect(plan.copies.map((file) => file.kind).sort()).toEqual(["agent", "skill"]);
    expect(plan.removals).toContain(join(configDir, "plugins", "roleplay-enforcer"));
  });

  it("uses an existing opencode.json instead of creating opencode.jsonc", async () => {
    const configDir = await tempConfigDir();
    const configFile = join(configDir, "opencode.json");
    await writeFile(configFile, "{}", "utf8");
    const plan = await buildInstallPlan({ repoRoot, configDir });
    expect(plan.configFile).toBe(configFile);
  });

  it("installs every plugin runtime module the entrypoint imports", async () => {
    const configDir = await tempConfigDir();
    const plan = await buildInstallPlan({
      repoRoot,
      configDir,
      configText: "",
      withPlugin: true,
    });

    const pluginFiles = plan.copies
      .filter((file) => file.kind === "plugin")
      .map((file) => file.source);
    const pluginRoot = join(repoRoot, "integrations/opencode/plugins/roleplay-enforcer");
    for (const file of ["index.ts", "runtime.ts", "logic.ts", "package.json"]) {
      expect(pluginFiles).toContain(join(pluginRoot, file));
    }
  });

  it("installs the plugin files only when explicitly requested, using auto-discovery only", async () => {
    const configDir = await tempConfigDir();
    const plan = await buildInstallPlan({
      repoRoot,
      configDir,
      configText: "",
      withPlugin: true,
    });

    expect(plan.copies.some((file) => file.kind === "plugin")).toBe(true);
    expect(parse(plan.nextText).plugins).toBeUndefined();

    await applyInstallPlan(plan, { isRunning: () => false, timestamp: "20261209000003" });
    const installed = parse(await readFile(join(configDir, "opencode.jsonc"), "utf8"));
    expect(installed.plugins).toBeUndefined();
    await expect(
      stat(join(configDir, "plugins", "roleplay-enforcer", "index.ts")),
    ).resolves.toBeTruthy();
  });
});

describe("OpenCode environment detection", () => {
  it("does not invoke the OpenCode CLI to find the config or service state", async () => {
    const source = await readFile(new URL("./installer.ts", import.meta.url), "utf8");
    expect(source).not.toContain('execFileSync("opencode"');
    expect(source).not.toContain('"service", "status"');
    expect(source).not.toContain('"debug", "paths"');
  });

  it("derives the config and state directories from the environment", () => {
    expect(
      detectConfigDir({
        HOME: "/home/test",
        XDG_CONFIG_HOME: "/home/test/.config-custom",
      } as NodeJS.ProcessEnv),
    ).toBe(join("/home/test/.config-custom", "opencode"));
    expect(
      resolveStateDir({
        HOME: "/home/test",
        XDG_STATE_HOME: "/home/test/.state-custom",
      } as NodeJS.ProcessEnv),
    ).toBe(join("/home/test/.state-custom", "opencode"));
  });

  it("resolves explicit configuration directories", () => {
    expect(resolveConfigDir("/tmp/opencode-config")).toBe(join("/tmp", "opencode-config"));
  });

  it("detects a live service from the state file and PID, not a stale URL", async () => {
    const stateDir = await tempConfigDir();
    const serviceFile = join(stateDir, "service.json");
    await writeFile(serviceFile, JSON.stringify({ pid: 4242, url: "http://stale.example" }));
    const readProcess = (pid: number): ProcessInfo | undefined =>
      pid === 4242 ? processInfo(4242, 1, SERVICE_COMMAND) : undefined;
    expect(isOpenCodeRunning({ stateDir, isPidRunning: (pid) => pid === 4242, readProcess })).toBe(
      true,
    );
    expect(isOpenCodeRunning({ stateDir, isPidRunning: () => false, readProcess })).toBe(false);
  });

  it("does not treat an unrelated live PID as OpenCode", async () => {
    const stateDir = await tempConfigDir();
    await writeFile(join(stateDir, "service.json"), JSON.stringify({ pid: 4242 }), "utf8");
    const readProcess = (pid: number): ProcessInfo | undefined =>
      pid === 4242 ? processInfo(4242, 1, "/usr/bin/python3 script.py") : undefined;
    const info = inspectOpenCodeRunning({ stateDir, isPidRunning: () => true, readProcess });
    expect(info).toMatchObject({ running: false, reason: "stale", pid: 4242 });
    expect(isOpenCodeRunning({ stateDir, isPidRunning: () => true, readProcess })).toBe(false);
  });

  it("names the TUI that restarted the background service", async () => {
    const stateDir = await tempConfigDir();
    await writeFile(join(stateDir, "service.json"), JSON.stringify({ pid: 4242 }), "utf8");
    const info = inspectOpenCodeRunning({
      stateDir,
      isPidRunning: () => true,
      readProcess: (pid) => {
        if (pid === 4242) return processInfo(4242, 5000, SERVICE_COMMAND);
        if (pid === 5000) return processInfo(5000, 1, TUI_COMMAND);
        return undefined;
      },
    });
    expect(info).toMatchObject({ running: true, reason: "tui", pid: 4242, tuiPid: 5000 });
    const message = formatOpenCodeRunningError(info);
    expect(message).toContain("TUI (PID 5000)");
    expect(message).toContain("PID 4242");
    expect(message).toContain("opencode service stop");
    expect(message).toContain("--force-running");
  });

  it("reports a detached background service without a TUI", async () => {
    const stateDir = await tempConfigDir();
    await writeFile(join(stateDir, "service.json"), JSON.stringify({ pid: 4242 }), "utf8");
    const info = inspectOpenCodeRunning({
      stateDir,
      isPidRunning: () => true,
      readProcess: (pid) => (pid === 4242 ? processInfo(4242, 1, SERVICE_COMMAND) : undefined),
    });
    expect(info).toMatchObject({ running: true, reason: "service", pid: 4242 });
    expect(formatOpenCodeRunningError(info)).toContain("background service");
  });

  it("ignores a zombie service PID", async () => {
    const stateDir = await tempConfigDir();
    await writeFile(join(stateDir, "service.json"), JSON.stringify({ pid: 4242 }), "utf8");
    const info = inspectOpenCodeRunning({
      stateDir,
      isPidRunning: () => true,
      readProcess: (pid) =>
        pid === 4242 ? processInfo(4242, 5000, SERVICE_COMMAND, true) : undefined,
    });
    expect(info).toMatchObject({ running: false, reason: "stale", pid: 4242 });
  });

  it("blocks conservatively when a live PID cannot be identified", async () => {
    const stateDir = await tempConfigDir();
    await writeFile(join(stateDir, "service.json"), JSON.stringify({ pid: 4242 }), "utf8");
    const info = inspectOpenCodeRunning({
      stateDir,
      isPidRunning: () => true,
      readProcess: () => undefined,
    });
    expect(info).toMatchObject({ running: true, reason: "unverified", pid: 4242 });
    expect(formatOpenCodeRunningError(info)).toContain("could not be identified");
  });

  it("treats a process that exits during inspection as stale", async () => {
    const stateDir = await tempConfigDir();
    await writeFile(join(stateDir, "service.json"), JSON.stringify({ pid: 4242 }), "utf8");
    let checks = 0;
    const info = inspectOpenCodeRunning({
      stateDir,
      isPidRunning: () => {
        checks += 1;
        return checks === 1;
      },
      readProcess: () => undefined,
    });
    expect(info).toMatchObject({ running: false, reason: "stale", pid: 4242 });
  });

  it("detects when the installer runs inside OpenCode", async () => {
    const stateDir = await tempConfigDir();
    const info = inspectOpenCodeRunning({
      stateDir,
      selfPid: 7000,
      readProcess: (pid) => {
        if (pid === 7000) return processInfo(7000, 6000, "node installer.js");
        if (pid === 6000) return processInfo(6000, 4242, "/usr/bin/bash -c pnpm install");
        if (pid === 4242) return processInfo(4242, 1, SERVICE_COMMAND);
        return undefined;
      },
    });
    expect(info).toMatchObject({
      running: true,
      reason: "inside-opencode",
      insideOpenCodePid: 4242,
    });
    expect(formatOpenCodeRunningError(info)).toContain("running inside OpenCode (PID 4242)");
  });

  it("treats missing or malformed service state as stopped", async () => {
    const stateDir = await tempConfigDir();
    expect(isOpenCodeRunning({ stateDir, isPidRunning: () => true })).toBe(false);
    await writeFile(join(stateDir, "service.json"), "{not json", "utf8");
    expect(isOpenCodeRunning({ stateDir, isPidRunning: () => true })).toBe(false);
  });

  it.runIf(process.platform === "linux")(
    "uses the real process table to reject an unrelated live PID",
    async () => {
      const stateDir = await tempConfigDir();
      await writeFile(join(stateDir, "service.json"), JSON.stringify({ pid: process.pid }), "utf8");
      expect(isOpenCodeRunning({ stateDir })).toBe(false);
    },
  );
});

describe("OpenCode roleplay installation", () => {
  it("does not write anything in dry-run mode", async () => {
    const configDir = await tempConfigDir();
    const configFile = join(configDir, "opencode.jsonc");
    const plan = await buildInstallPlan({
      repoRoot,
      configDir,
      configFile,
      configText: configWith(),
    });

    const result = await applyInstallPlan(plan, {
      dryRun: true,
      isRunning: () => true,
      timestamp: "20261209000000",
    });
    expect(result.written).toEqual([]);
    await expect(stat(configFile)).rejects.toThrow();
  });

  it("refuses to apply while OpenCode is running", async () => {
    const configDir = await tempConfigDir();
    const configFile = join(configDir, "opencode.jsonc");
    const original = configWith();
    await writeFile(configFile, original, "utf8");
    const plan = await buildInstallPlan({ repoRoot, configDir, configFile });

    await expect(
      applyInstallPlan(plan, { isRunning: () => true, timestamp: "20261209000000" }),
    ).rejects.toThrow(/OpenCode is running/);
    expect(await readFile(configFile, "utf8")).toBe(original);
  });

  it("uses the detailed running message in the apply guard", async () => {
    const configDir = await tempConfigDir();
    const configFile = join(configDir, "opencode.jsonc");
    await writeFile(configFile, configWith(), "utf8");
    const plan = await buildInstallPlan({ repoRoot, configDir, configFile });

    await expect(
      applyInstallPlan(plan, {
        isRunning: () => true,
        describeRunning: () => "custom running message",
        timestamp: "20261209000000",
      }),
    ).rejects.toThrow("custom running message");
  });

  it("allows --force-running to bypass a running service", async () => {
    const configDir = await tempConfigDir();
    const configFile = join(configDir, "opencode.jsonc");
    await writeFile(configFile, configWith(), "utf8");
    const plan = await buildInstallPlan({ repoRoot, configDir, configFile });

    const result = await applyInstallPlan(plan, {
      isRunning: () => true,
      forceRunning: true,
      timestamp: "20261209000000",
    });
    expect(result.written.length).toBeGreaterThan(0);
    expect(parse(await readFile(configFile, "utf8")).mcp.servers.roleplay).toBeDefined();
  });

  it("backs up the config and installs files atomically", async () => {
    const configDir = await tempConfigDir();
    const configFile = join(configDir, "opencode.jsonc");
    await writeFile(configFile, configWith(), "utf8");
    const plan = await buildInstallPlan({ repoRoot, configDir, configFile });

    const result = await applyInstallPlan(plan, {
      isRunning: () => false,
      timestamp: "20261209000000",
    });
    expect(result.backups).toContain(`${configFile}.bak-20261209000000`);
    const installed = parse(await readFile(configFile, "utf8"));
    expect(installed.mcp.servers.roleplay).toBeDefined();
    await expect(stat(join(configDir, "agents", "roleplay.md"))).resolves.toBeTruthy();
    await expect(
      stat(join(configDir, "skills", "roleplay-import", "SKILL.md")),
    ).resolves.toBeTruthy();
    await expect(stat(`${configFile}.tmp-${process.pid}`)).rejects.toThrow();
  });

  it("preserves the config file mode", async () => {
    const configDir = await tempConfigDir();
    const configFile = join(configDir, "opencode.jsonc");
    await writeFile(configFile, configWith(), { encoding: "utf8", mode: 0o600 });
    const plan = await buildInstallPlan({ repoRoot, configDir, configFile });

    await applyInstallPlan(plan, {
      isRunning: () => false,
      timestamp: "20261209000005",
    });
    expect((await stat(configFile)).mode & 0o777).toBe(0o600);
  });

  it("keeps a symlinked config linked", async () => {
    const configDir = await tempConfigDir();
    const dotfiles = await tempConfigDir();
    const target = join(dotfiles, "opencode.jsonc");
    const configFile = join(configDir, "opencode.jsonc");
    await writeFile(target, configWith(), "utf8");
    await symlink(target, configFile);

    const plan = await buildInstallPlan({ repoRoot, configDir, configFile });
    await applyInstallPlan(plan, {
      isRunning: () => false,
      timestamp: "20261209000006",
    });

    expect((await lstat(configFile)).isSymbolicLink()).toBe(true);
    expect(parse(await readFile(target, "utf8")).mcp.servers.roleplay).toBeDefined();
  });

  it("leaves the config unchanged when a copy fails", async () => {
    const configDir = await tempConfigDir();
    const missingRepo = await tempConfigDir();
    const configFile = join(configDir, "opencode.jsonc");
    const original = configWith();
    await writeFile(configFile, original, "utf8");
    const plan = await buildInstallPlan({
      repoRoot: missingRepo,
      configDir,
      configFile,
    });

    await expect(
      applyInstallPlan(plan, { isRunning: () => false, timestamp: "20261209000004" }),
    ).rejects.toThrow();
    expect(await readFile(configFile, "utf8")).toBe(original);
  });

  it("restores stale paths when a later copy fails", async () => {
    const configDir = await tempConfigDir();
    const missingRepo = await tempConfigDir();
    const configFile = join(configDir, "opencode.jsonc");
    const pluginDir = join(configDir, "plugins", "roleplay-enforcer");
    await writeFile(configFile, configWith(), "utf8");
    await mkdir(pluginDir, { recursive: true });
    await writeFile(join(pluginDir, "index.ts"), "// old plugin", "utf8");

    const plan = await buildInstallPlan({
      repoRoot: missingRepo,
      configDir,
      configFile,
    });
    await expect(
      applyInstallPlan(plan, { isRunning: () => false, timestamp: "20261209000007" }),
    ).rejects.toThrow();

    expect(await readFile(join(pluginDir, "index.ts"), "utf8")).toBe("// old plugin");
  });

  it("uninstalls only the roleplay files and config entries", async () => {
    const configDir = await tempConfigDir();
    const configFile = join(configDir, "opencode.jsonc");
    await writeFile(configFile, configWith(), "utf8");
    const install = await buildInstallPlan({ repoRoot, configDir, configFile });
    await applyInstallPlan(install, { isRunning: () => false, timestamp: "20261209000001" });

    const uninstall = await buildInstallPlan({
      repoRoot,
      configDir,
      configFile,
      uninstall: true,
    });
    await applyInstallPlan(uninstall, { isRunning: () => false, timestamp: "20261209000002" });

    const config = parse(await readFile(configFile, "utf8"));
    expect(config.mcp.servers.roleplay).toBeUndefined();
    expect(config.mcp.servers.existing).toBeDefined();
    expect(config.plugins).toContainEqual({
      package: "existing-plugin",
      options: { x: true },
    });
    await expect(stat(join(configDir, "agents", "roleplay.md"))).rejects.toThrow();
    await expect(stat(join(configDir, "skills", "roleplay-import", "SKILL.md"))).rejects.toThrow();
  });
});

describe("OpenCode installer configuration edge cases", () => {
  it("handles comment-only configs and rejects non-object or malformed configs", () => {
    expect(() => planConfigUpdate("// only a comment\n", { repoRoot })).toThrow(
      /config is invalid/i,
    );
    expect(() => planConfigUpdate("[]", { repoRoot })).toThrow(/JSON object/);
    expect(() => planConfigUpdate("null", { repoRoot })).toThrow(/JSON object/);
    expect(() => planConfigUpdate("{not json", { repoRoot })).toThrow(/config is invalid/i);
    expect(() => planConfigUpdate('{"plugins":{}}', { repoRoot })).toThrow(/non-array plugins/);
    expect(() => planConfigUpdate('{"permissions":{}}', { repoRoot })).toThrow(
      /non-array permissions/,
    );
    expect(() =>
      planConfigUpdate('{"mcp":{"servers":{"roleplay":{}}},"permissions":{}}', {
        repoRoot,
        uninstall: true,
      }),
    ).toThrow(/non-array permissions/);
  });

  it("filters string plugins and uninstalls configs without permissions", () => {
    const original = JSON.stringify({
      $schema: "https://opencode.ai/config.json",
      mcp: { servers: { roleplay: { type: "local" } } },
      plugins: ["other-plugin", ROLEPLAY_PLUGIN_PACKAGE],
    });
    const installed = planConfigUpdate(original, { repoRoot });
    expect(parse(installed.text).plugins).toEqual(["other-plugin"]);

    const removed = planConfigUpdate(original, { repoRoot, uninstall: true });
    expect(parse(removed.text).plugins).toEqual(["other-plugin"]);

    const noPermissions = planConfigUpdate(
      '{"$schema":"https://opencode.ai/config.json","mcp":{"servers":{"roleplay":{}}}}',
      { repoRoot, uninstall: true },
    );
    expect(parse(noPermissions.text).permissions).toBeUndefined();
  });

  it("resolves config file candidates and environment directories across platforms", () => {
    const previous = {
      OPENCODE_CONFIG_DIR: process.env.OPENCODE_CONFIG_DIR,
      OPENCODE_STATE_DIR: process.env.OPENCODE_STATE_DIR,
    };
    const platform = Object.getOwnPropertyDescriptor(process, "platform")!;
    try {
      const configDir = join(tmpdir(), "roleplay-config-seed");
      expect(resolveConfigFile(configDir)).toBe(join(configDir, "opencode.jsonc"));

      process.env.OPENCODE_CONFIG_DIR = "/tmp/explicit-config";
      process.env.OPENCODE_STATE_DIR = "/tmp/explicit-state";
      expect(resolveConfigDir()).toBe("/tmp/explicit-config");
      expect(detectConfigDir({ OPENCODE_CONFIG_DIR: "/tmp/cfg" } as NodeJS.ProcessEnv)).toBe(
        "/tmp/cfg",
      );
      expect(resolveStateDir({ OPENCODE_STATE_DIR: "/tmp/state" } as NodeJS.ProcessEnv)).toBe(
        "/tmp/state",
      );
      expect(detectConfigDir({ HOME: "/home/test" } as NodeJS.ProcessEnv)).toBe(
        join("/home/test", ".config", "opencode"),
      );
      expect(detectConfigDir({} as NodeJS.ProcessEnv)).toBe(join(homedir(), ".config", "opencode"));
      expect(resolveStateDir({ HOME: "/home/test" } as NodeJS.ProcessEnv)).toBe(
        join("/home/test", ".local", "state", "opencode"),
      );
      expect(resolveStateDir({} as NodeJS.ProcessEnv)).toBe(
        join(homedir(), ".local", "state", "opencode"),
      );

      Object.defineProperty(process, "platform", { value: "darwin", configurable: true });
      expect(detectConfigDir({ HOME: "/home/test" } as NodeJS.ProcessEnv)).toBe(
        join("/home/test", "Library", "Application Support", "opencode"),
      );
      expect(resolveStateDir({ HOME: "/home/test" } as NodeJS.ProcessEnv)).toBe(
        join("/home/test", "Library", "Application Support", "opencode", "state"),
      );

      Object.defineProperty(process, "platform", { value: "win32", configurable: true });
      expect(detectConfigDir({ HOME: "/home/test" } as NodeJS.ProcessEnv)).toBe(
        join("/home/test", "AppData", "Roaming", "opencode"),
      );
      expect(
        detectConfigDir({ HOME: "/home/test", APPDATA: "/custom/appdata" } as NodeJS.ProcessEnv),
      ).toBe(join("/custom/appdata", "opencode"));
      expect(resolveStateDir({ HOME: "/home/test" } as NodeJS.ProcessEnv)).toBe(
        join("/home/test", "AppData", "Local", "opencode", "state"),
      );
      expect(
        resolveStateDir({
          HOME: "/home/test",
          LOCALAPPDATA: "/custom/local",
        } as NodeJS.ProcessEnv),
      ).toBe(join("/custom/local", "opencode", "state"));
    } finally {
      Object.defineProperty(process, "platform", platform);
      if (previous.OPENCODE_CONFIG_DIR === undefined) delete process.env.OPENCODE_CONFIG_DIR;
      else process.env.OPENCODE_CONFIG_DIR = previous.OPENCODE_CONFIG_DIR;
      if (previous.OPENCODE_STATE_DIR === undefined) delete process.env.OPENCODE_STATE_DIR;
      else process.env.OPENCODE_STATE_DIR = previous.OPENCODE_STATE_DIR;
    }
  });

  it("resolves an existing opencode.jsonc by default", async () => {
    const configDir = await tempConfigDir();
    const configFile = join(configDir, "opencode.jsonc");
    await writeFile(configFile, configWith(), "utf8");
    const plan = await buildInstallPlan({ repoRoot, configDir });
    expect(plan.configFile).toBe(configFile);
    const resolved = await import("./installer.js");
    expect(resolved.resolveConfigFile(configDir)).toBe(configFile);
  });

  it("reports blank or failing running descriptions and fallback timestamp/messages", async () => {
    const configDir = await tempConfigDir();
    const configFile = join(configDir, "opencode.jsonc");
    await writeFile(configFile, configWith(), "utf8");
    const plan = await buildInstallPlan({ repoRoot, configDir, configFile });
    await expect(
      applyInstallPlan(plan, {
        isRunning: () => true,
        describeRunning: () => "",
        timestamp: "20261209000000",
      }),
    ).rejects.toThrow(OPENCODE_RUNNING_FALLBACK);
    await expect(
      applyInstallPlan(plan, {
        isRunning: () => true,
        describeRunning: () => {
          throw new Error("probe failed");
        },
        timestamp: "20261209000000",
      }),
    ).rejects.toThrow(/OpenCode is running/);

    await applyInstallPlan(plan, { isRunning: () => false, timestamp: "20261209000001" });
    const unchanged = await buildInstallPlan({ repoRoot, configDir, configFile });
    expect(unchanged.configChanged).toBe(false);
    const result = await applyInstallPlan(unchanged, { isRunning: () => false });
    expect(result.written).toEqual([]);
  });

  it("rolls back replaced and created copies when the config write fails", async () => {
    const configDir = await tempConfigDir();
    const configFile = join(configDir, "opencode.jsonc");
    await writeFile(configFile, configWith(), "utf8");
    const agentFile = join(configDir, "agents", "roleplay.md");
    await mkdir(join(configDir, "agents"), { recursive: true });
    await writeFile(agentFile, "old agent", "utf8");
    const plan = await buildInstallPlan({ repoRoot, configDir, configFile });
    const temporary = `${configFile}.tmp-${process.pid}`;
    await symlink("/nonexistent-target", temporary);
    await expect(
      applyInstallPlan(plan, { isRunning: () => false, timestamp: "20261209000008" }),
    ).rejects.toThrow();
    expect(await readFile(agentFile, "utf8")).toBe("old agent");
    await expect(stat(join(configDir, "skills", "roleplay-import", "SKILL.md"))).rejects.toThrow();
    await expect(lstat(temporary)).rejects.toThrow();
  });

  it("writes through a dangling config symlink", async () => {
    const configDir = await tempConfigDir();
    const dotfiles = await tempConfigDir();
    const target = join(dotfiles, "opencode.jsonc");
    const configFile = join(configDir, "opencode.jsonc");
    await symlink(target, configFile);
    const plan = await buildInstallPlan({ repoRoot, configDir, configFile, configText: "" });
    await applyInstallPlan(plan, { isRunning: () => false, timestamp: "20261209000009" });
    expect((await lstat(configFile)).isSymbolicLink()).toBe(true);
    expect(parse(await readFile(target, "utf8")).mcp.servers.roleplay).toBeDefined();
  });

  it("formats fallback and stopped running errors", () => {
    expect(formatOpenCodeRunningError({ running: false, reason: "stopped" })).toBe(
      OPENCODE_RUNNING_FALLBACK,
    );
    expect(formatOpenCodeRunningError({ running: false, reason: "stale", pid: 1 })).toBe(
      OPENCODE_RUNNING_FALLBACK,
    );
  });
});

describe("OpenCode installer more configuration paths", () => {
  it("removes a plugins array that only contained the roleplay plugin", () => {
    const onlyRoleplay = JSON.stringify({
      $schema: "https://opencode.ai/config.json",
      plugins: [ROLEPLAY_PLUGIN_PACKAGE],
    });
    const plan = planConfigUpdate(onlyRoleplay, { repoRoot });
    expect(parse(plan.text).plugins).toBeUndefined();
  });

  it("reads missing config files as empty and writes to new paths", async () => {
    const configDir = await tempConfigDir();
    const missingConfig = join(configDir, "opencode.jsonc");
    const plan = await buildInstallPlan({
      repoRoot,
      configDir,
      configFile: missingConfig,
    });
    expect(plan.originalText).toBe("");
    await applyInstallPlan(plan, { isRunning: () => false, timestamp: "20261209000010" });
    expect(parse(await readFile(missingConfig, "utf8")).mcp.servers.roleplay).toBeDefined();
  });

  it("writes packaged runtime paths and environment into the OpenCode config", async () => {
    const configDir = await tempConfigDir();
    const original = JSON.stringify({
      $schema: "https://opencode.ai/config.json",
      mcp: {
        servers: {
          roleplay: {
            environment: { EXISTING: "keep", ROLEPLAY_DATA_DIR: "/old" },
          },
        },
      },
    });
    const configFile = join(configDir, "opencode.jsonc");
    await writeFile(configFile, original, "utf8");
    const plan = await buildInstallPlan({
      repoRoot,
      configDir,
      configFile,
      nodePath: "/opt/RoleplayMCP/node",
      mcpEntry: "/opt/RoleplayMCP/packages/mcp/dist/index.js",
      runtimeEnv: {
        ROLEPLAY_PACKAGED: "1",
        ROLEPLAY_DATA_DIR: "/home/player/.local/share/roleplaymcp/data",
        ROLEPLAY_MIGRATIONS_DIR: "/opt/RoleplayMCP/packages/core/drizzle",
      },
    });
    const config = parse(plan.nextText);
    expect(config.mcp.servers.roleplay.command).toEqual([
      "/opt/RoleplayMCP/node",
      "/opt/RoleplayMCP/packages/mcp/dist/index.js",
    ]);
    expect(config.mcp.servers.roleplay.environment).toEqual({
      EXISTING: "keep",
      LOG_LEVEL: "warn",
      ROLEPLAY_PACKAGED: "1",
      ROLEPLAY_DATA_DIR: "/home/player/.local/share/roleplaymcp/data",
      ROLEPLAY_MIGRATIONS_DIR: "/opt/RoleplayMCP/packages/core/drizzle",
    });
  });
});
