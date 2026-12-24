import { EventEmitter } from "node:events";
import { access, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type * as NodeChildProcess from "node:child_process";
import { afterEach, describe, expect, it, vi } from "vitest";
import { parse } from "jsonc-parser";
import type * as InstallerModule from "./installer.js";
import { localDatabaseStatus } from "@roleplay/core";

const { spawnMock, inspectMock } = vi.hoisted(() => ({
  spawnMock: vi.fn(),
  inspectMock: vi.fn(),
}));
vi.mock("node:child_process", async (importOriginal) => {
  const actual = await importOriginal<typeof NodeChildProcess>();
  return { ...actual, spawn: spawnMock };
});
vi.mock("./installer.js", async (importOriginal) => {
  const actual = await importOriginal<typeof InstallerModule>();
  return { ...actual, inspectOpenCodeRunning: inspectMock };
});

inspectMock.mockReturnValue({ running: false, reason: "stopped" });

const { formatCliError, runCli } = await import("./cli.js");

const repoRoot = resolve(fileURLToPath(new URL("../..", import.meta.url)));
const tempDirs: string[] = [];

function capture() {
  let out = "";
  let err = "";
  return {
    io: {
      out: (message: string) => {
        out += message;
      },
      err: (message: string) => {
        err += message;
      },
    },
    get out() {
      return out;
    },
    get err() {
      return err;
    },
  };
}

async function tempDir(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "roleplay-cli-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  spawnMock.mockReset();
  inspectMock.mockReset();
  inspectMock.mockReturnValue({ running: false, reason: "stopped" });
  vi.restoreAllMocks();
  while (tempDirs.length > 0) {
    await rm(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe("roleplaymcp CLI", () => {
  it("prints help, rejects unknown commands and formats errors", async () => {
    const captured = capture();
    expect(await runCli([], {}, captured.io)).toBe(0);
    expect(captured.out).toContain("Usage:");
    const second = capture();
    expect(await runCli(["--help"], {}, second.io)).toBe(0);
    expect(second.out).toContain("roleplaymcp setup");
    const unknown = capture();
    expect(await runCli(["unknown"], {}, unknown.io)).toBe(1);
    expect(unknown.err).toContain("Unknown command: unknown");
    expect(formatCliError(new Error("boom"))).toBe("boom");
    expect(formatCliError("plain failure")).toBe("plain failure");
  });

  it("uses the default stdio streams when no IO is provided", async () => {
    const stdout = vi.spyOn(process.stdout, "write").mockImplementation(() => true);
    const stderr = vi.spyOn(process.stderr, "write").mockImplementation(() => true);
    expect(await runCli(["help"])).toBe(0);
    expect(stdout).toHaveBeenCalledWith(expect.stringContaining("Usage:"));
    expect(await runCli(["nope"])).toBe(1);
    expect(stderr).toHaveBeenCalledWith(expect.stringContaining("Unknown command: nope"));
  });

  it("starts the web launcher with a fixed port and reports exit codes", async () => {
    const makeChild = (finish: (child: EventEmitter) => void) => {
      const child = new EventEmitter();
      spawnMock.mockImplementationOnce(() => {
        queueMicrotask(() => finish(child));
        return child;
      });
      return child;
    };
    makeChild((child) => child.emit("exit", 7, null));
    const captured = capture();
    expect(
      await runCli(
        ["start", "--port=51234", "--data-dir=/tmp/roleplay-cli-data"],
        { CUSTOM: "1" },
        captured.io,
      ),
    ).toBe(7);
    expect(spawnMock).toHaveBeenCalledWith(
      process.execPath,
      [join(repoRoot, "packages", "web", "dist", "index.js")],
      expect.objectContaining({
        cwd: repoRoot,
        stdio: "inherit",
        env: expect.objectContaining({
          CUSTOM: "1",
          ROLEPLAY_PACKAGED: "1",
          ROLEPLAY_DATA_DIR: resolve("/tmp/roleplay-cli-data"),
          ROLEPLAY_WEB_HOST: "127.0.0.1",
          ROLEPLAY_WEB_PORT: "51234",
          ROLEPLAY_OPEN_BROWSER: "1",
        }),
      }),
    );
    expect(captured.out).toContain("http://127.0.0.1:51234");

    makeChild((child) => child.emit("exit", null, "SIGTERM"));
    const second = capture();
    expect(
      await runCli(
        ["start", "--port=51235"],
        { ROLEPLAY_DATA_DIR: "/tmp/default-roleplay-data" },
        second.io,
      ),
    ).toBe(1);

    makeChild((child) => child.emit("error", new Error("spawn failed")));
    const failed = capture();
    expect(await runCli(["start"], {}, failed.io)).toBe(1);
    expect(failed.err).toContain("spawn failed");
  });

  it("validates explicit ports and picks a free port when omitted", async () => {
    for (const port of ["0", "65536", "abc", "1.5"]) {
      const captured = capture();
      expect(await runCli(["start", `--port=${port}`], {}, captured.io)).toBe(1);
      expect(captured.err).toContain("Invalid port");
    }

    spawnMock.mockImplementationOnce(() => {
      const child = new EventEmitter();
      queueMicrotask(() => child.emit("exit", 0, null));
      return child;
    });
    const captured = capture();
    expect(await runCli(["start", "--data-dir=/tmp/free-port-data"], {}, captured.io)).toBe(0);
    expect(captured.out).toMatch(/Starting RoleplayMCP at http:\/\/127\.0\.0\.1:\d+/);
  });

  it("reports uninitialized status and handles setup, running/stopped status, and stop", async () => {
    const root = await tempDir();
    const dataDir = join(root, "data");
    const configDir = join(root, "config");
    const stateDir = join(root, "state");
    const env = { ...process.env, LOG_LEVEL: "silent" };

    const uninitialized = capture();
    expect(
      await runCli(["status", "--data-dir=" + join(root, "missing")], env, uninitialized.io),
    ).toBe(0);
    expect(uninitialized.out).toContain("not initialized");

    const first = capture();
    expect(
      await runCli(
        [
          "setup",
          "--config-dir=" + configDir,
          "--state-dir=" + stateDir,
          "--data-dir=" + dataDir,
          "--with-plugin",
        ],
        env,
        first.io,
      ),
    ).toBe(0);
    expect(first.out).toContain("RoleplayMCP is ready for OpenCode.");
    expect(first.out).toContain("updated");
    const configText = await readFile(join(configDir, "opencode.jsonc"), "utf8");
    const config = parse(configText) as {
      mcp: {
        servers: {
          roleplay: {
            command: string[];
            env?: Record<string, string>;
            environment: Record<string, string>;
          };
        };
      };
    };
    expect(config.mcp.servers.roleplay.command).toEqual([
      process.execPath,
      join(repoRoot, "packages", "mcp", "dist", "index.js"),
    ]);
    expect(config.mcp.servers.roleplay.environment).toMatchObject({
      ROLEPLAY_PACKAGED: "1",
      ROLEPLAY_DATA_DIR: dataDir,
      ROLEPLAY_MIGRATIONS_DIR: join(repoRoot, "packages", "core", "drizzle"),
    });
    expect(await localDatabaseStatus(dataDir)).toMatchObject({ state: "running" });

    const running = capture();
    expect(await runCli(["status", "--data-dir=" + dataDir], env, running.io)).toBe(0);
    expect(running.out).toMatch(/RoleplayMCP database: running on 127\.0\.0\.1:\d+/);

    inspectMock.mockReturnValue({ running: true, reason: "service", pid: 4242 });
    const blocked = capture();
    expect(
      await runCli(
        ["setup", "--config-dir=" + configDir, "--state-dir=" + stateDir, "--data-dir=" + dataDir],
        env,
        blocked.io,
      ),
    ).toBe(1);
    expect(blocked.err).toContain("background service is running");
    const forced = capture();
    expect(
      await runCli(
        [
          "setup",
          "--config-dir=" + configDir,
          "--state-dir=" + stateDir,
          "--data-dir=" + dataDir,
          "--force-running",
        ],
        env,
        forced.io,
      ),
    ).toBe(0);
    inspectMock.mockReturnValue({ running: false, reason: "stopped" });

    const second = capture();
    expect(
      await runCli(
        ["setup", "--config-dir=" + configDir, "--state-dir=" + stateDir, "--data-dir=" + dataDir],
        env,
        second.io,
      ),
    ).toBe(0);
    expect(second.out).toContain("unchanged");

    const stopped = capture();
    expect(await runCli(["stop", "--data-dir=" + dataDir], env, stopped.io)).toBe(0);
    expect(stopped.out).toContain("stopped");

    const stoppedStatus = capture();
    expect(await runCli(["status", "--data-dir=" + dataDir], env, stoppedStatus.io)).toBe(0);
    expect(stoppedStatus.out).toContain("RoleplayMCP database: stopped");

    const noopStop = capture();
    expect(await runCli(["stop", "--data-dir=" + dataDir], env, noopStop.io)).toBe(0);
    expect(noopStop.out).toContain("was not running");

    inspectMock.mockReturnValue({ running: true, reason: "service", pid: 4242 });
    const blockedUninstall = capture();
    expect(
      await runCli(
        [
          "uninstall",
          "--config-dir=" + configDir,
          "--state-dir=" + stateDir,
          "--data-dir=" + dataDir,
        ],
        env,
        blockedUninstall.io,
      ),
    ).toBe(1);
    expect(blockedUninstall.err).toContain("background service is running");
    inspectMock.mockReturnValue({ running: false, reason: "stopped" });

    const restart = capture();
    expect(
      await runCli(
        ["setup", "--config-dir=" + configDir, "--data-dir=" + dataDir],
        env,
        restart.io,
      ),
    ).toBe(0);
    expect(restart.out).toContain("unchanged");

    const uninstall = capture();
    expect(
      await runCli(
        ["uninstall", "--config-dir=" + configDir, "--data-dir=" + dataDir, "--force-running"],
        env,
        uninstall.io,
      ),
    ).toBe(0);
    expect(uninstall.out).toContain("RoleplayMCP removed from OpenCode");
    expect(uninstall.out).toContain("database stopped");
    expect(uninstall.out).toContain("Local campaign data was preserved");
    const cleanedConfig = parse(await readFile(join(configDir, "opencode.jsonc"), "utf8")) as {
      mcp?: { servers?: Record<string, unknown> };
      permissions?: unknown[];
    };
    expect(cleanedConfig.mcp?.servers?.roleplay).toBeUndefined();
    expect(cleanedConfig.permissions).toBeUndefined();
    await expect(access(join(configDir, "agents", "roleplay.md"))).rejects.toThrow();
    await expect(access(join(configDir, "skills", "roleplay-import"))).rejects.toThrow();
    await expect(access(join(configDir, "plugins", "roleplay-enforcer"))).rejects.toThrow();

    const secondUninstall = capture();
    expect(
      await runCli(
        ["uninstall", "--config-dir=" + configDir, "--data-dir=" + dataDir],
        env,
        secondUninstall.io,
      ),
    ).toBe(0);
    expect(secondUninstall.out).toContain("was not running");
  }, 120_000);
});
