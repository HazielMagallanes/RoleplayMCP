import { afterEach, describe, expect, it } from "vitest";
import { lstat, mkdir, mkdtemp, readFile, rm, stat, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parse } from "jsonc-parser";
import {
  applyInstallPlan,
  buildInstallPlan,
  detectConfigDir,
  isOpenCodeRunning,
  planConfigUpdate,
  resolveConfigDir,
  resolveStateDir,
  ROLEPLAY_PLUGIN_PACKAGE,
} from "./installer.js";

const repoRoot = process.cwd();
const tempDirs: string[] = [];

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
    expect(isOpenCodeRunning({ stateDir, isPidRunning: (pid) => pid === 4242 })).toBe(true);
    expect(isOpenCodeRunning({ stateDir, isPidRunning: () => false })).toBe(false);
  });

  it("uses the process check by default", async () => {
    const stateDir = await tempConfigDir();
    await writeFile(join(stateDir, "service.json"), JSON.stringify({ pid: process.pid }), "utf8");
    expect(isOpenCodeRunning({ stateDir })).toBe(true);
  });

  it("treats missing or malformed service state as stopped", async () => {
    const stateDir = await tempConfigDir();
    expect(isOpenCodeRunning({ stateDir, isPidRunning: () => true })).toBe(false);
    await writeFile(join(stateDir, "service.json"), "{not json", "utf8");
    expect(isOpenCodeRunning({ stateDir, isPidRunning: () => true })).toBe(false);
  });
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
