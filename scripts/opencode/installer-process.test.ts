import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type * as NodeChildProcess from "node:child_process";
import type * as NodeFs from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ProcessInfo } from "./installer.js";

const control = vi.hoisted(() => ({
  readOverride: null as ((path: string) => { value?: string; error?: Error } | undefined) | null,
  execOverride: null as (() => string) | null,
}));

vi.mock("node:fs", async (importOriginal) => {
  const actual = await importOriginal<typeof NodeFs>();
  return {
    ...actual,
    readFileSync: ((path: Parameters<typeof actual.readFileSync>[0], options?: unknown) => {
      if (control.readOverride) {
        const override = control.readOverride(String(path));
        if (override) {
          if (override.error) throw override.error;
          return override.value;
        }
      }
      return (actual.readFileSync as (...args: unknown[]) => unknown)(path, options);
    }) as typeof actual.readFileSync,
  };
});

vi.mock("node:child_process", async (importOriginal) => {
  const actual = await importOriginal<typeof NodeChildProcess>();
  return {
    ...actual,
    execFileSync: ((command: string, args?: unknown, options?: unknown) => {
      if (control.execOverride) return control.execOverride();
      return (actual.execFileSync as (...callArgs: unknown[]) => unknown)(command, args, options);
    }) as typeof actual.execFileSync,
  };
});

import { inspectOpenCodeRunning } from "./installer.js";

const platformDescriptor = Object.getOwnPropertyDescriptor(process, "platform")!;
const SERVICE_COMMAND = "/usr/bin/opencode serve --service";
const dirs: string[] = [];

function setPlatform(value: NodeJS.Platform): void {
  Object.defineProperty(process, "platform", { value, configurable: true });
}

function info(pid: number, ppid: number, command: string, zombie = false): ProcessInfo {
  return { pid, ppid, command, zombie };
}

async function stateDirWith(contents: string | null): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "roleplay-installer-process-"));
  dirs.push(dir);
  if (contents !== null) {
    await writeFile(join(dir, "service.json"), contents, "utf8");
  }
  return dir;
}

afterEach(async () => {
  control.readOverride = null;
  control.execOverride = null;
  Object.defineProperty(process, "platform", platformDescriptor);
  delete process.env.OPENCODE_STATE_DIR;
  vi.restoreAllMocks();
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

describe("OpenCode process inspection edge paths", () => {
  it("handles malformed Linux /proc entries and cmdline fallbacks", async () => {
    setPlatform("linux");
    const stateDir = await stateDirWith(JSON.stringify({ pid: 4242 }));

    const inspectWithStat = (stat: string, cmdline: { value?: string; error?: Error }) => {
      control.readOverride = (path) => {
        if (path === "/proc/4242/stat") return { value: stat };
        if (path === "/proc/4242/cmdline") return cmdline;
        return undefined;
      };
      return inspectOpenCodeRunning({ stateDir, isPidRunning: () => true });
    };

    expect(inspectWithStat("malformed", { value: "" })).toMatchObject({
      running: true,
      reason: "unverified",
      pid: 4242,
    });
    expect(inspectWithStat("4242 (node) ", { value: "" })).toMatchObject({
      running: true,
      reason: "unverified",
    });
    expect(inspectWithStat("4242 (node) S 1 0 0", { value: "" })).toMatchObject({
      running: false,
      reason: "stale",
      pid: 4242,
    });
    expect(inspectWithStat("4242 ) S 1 0", { value: "" })).toMatchObject({
      running: false,
      reason: "stale",
    });
    expect(
      inspectWithStat("4242 (node) Z 1 0", { value: "opencode serve --service\0" }),
    ).toMatchObject({ running: false, reason: "stale" });

    control.readOverride = (path) =>
      path === "/proc/4242/stat" ? { error: new Error("gone") } : undefined;
    expect(inspectOpenCodeRunning({ stateDir, isPidRunning: () => true })).toMatchObject({
      running: true,
      reason: "unverified",
    });
  });

  it("reads and validates ps output for non-Linux platforms", async () => {
    setPlatform("darwin");
    const stateDir = await stateDirWith(JSON.stringify({ pid: 4242 }));

    control.execOverride = () => "1 S /usr/bin/opencode serve --service\n";
    expect(inspectOpenCodeRunning({ stateDir, isPidRunning: () => true })).toMatchObject({
      running: true,
      reason: "service",
      pid: 4242,
    });

    for (const output of ["notnum S /usr/bin/opencode", "-1 S /usr/bin/opencode", "1", "1 S"]) {
      control.execOverride = () => output;
      expect(inspectOpenCodeRunning({ stateDir, isPidRunning: () => true }), output).toMatchObject({
        running: true,
        reason: "unverified",
        pid: 4242,
      });
    }

    control.execOverride = () => {
      throw new Error("ps failed");
    };
    expect(inspectOpenCodeRunning({ stateDir, isPidRunning: () => true })).toMatchObject({
      running: true,
      reason: "unverified",
    });

    setPlatform("win32");
    expect(inspectOpenCodeRunning({ stateDir, isPidRunning: () => true })).toMatchObject({
      running: true,
      reason: "unverified",
    });
  });

  it("treats EPERM as a live PID and ESRCH as stopped", async () => {
    const stateDir = await stateDirWith(JSON.stringify({ pid: 4242 }));
    const readProcess = (pid: number): ProcessInfo | undefined =>
      pid === 4242 ? info(4242, 0, SERVICE_COMMAND) : undefined;

    const kill = vi.spyOn(process, "kill").mockImplementation(() => {
      throw Object.assign(new Error("denied"), { code: "EPERM" });
    });
    expect(inspectOpenCodeRunning({ stateDir, readProcess }).running).toBe(true);

    kill.mockImplementation(() => {
      throw Object.assign(new Error("missing"), { code: "ESRCH" });
    });
    expect(inspectOpenCodeRunning({ stateDir, readProcess })).toMatchObject({
      running: false,
      reason: "stale",
      pid: 4242,
    });
  });

  it("inspects ancestor chains and TUI parents with all guard paths", async () => {
    const emptyState = await stateDirWith(null);
    expect(
      inspectOpenCodeRunning({ stateDir: emptyState, selfPid: 0 }).insideOpenCodePid,
    ).toBeUndefined();

    const readCycle = (pid: number): ProcessInfo | undefined => {
      if (pid === 7000) return info(7000, 6000, "node installer.js");
      if (pid === 6000) return info(6000, 7000, "/bin/bash");
      return undefined;
    };
    expect(
      inspectOpenCodeRunning({ stateDir: emptyState, selfPid: 7000, readProcess: readCycle }),
    ).toMatchObject({ running: false, reason: "stopped" });

    expect(
      inspectOpenCodeRunning({
        stateDir: emptyState,
        selfPid: 7000,
        readProcess: () => undefined,
      }),
    ).toMatchObject({ running: false, reason: "stopped" });

    expect(
      inspectOpenCodeRunning({
        stateDir: emptyState,
        selfPid: 7000,
        readProcess: (pid) => (pid === 7000 ? info(7000, 6000, "node installer.js") : undefined),
      }),
    ).toMatchObject({ running: false, reason: "stopped" });

    expect(
      inspectOpenCodeRunning({
        stateDir: emptyState,
        selfPid: 7000,
        readProcess: (pid) => {
          if (pid === 7000) return info(7000, 6000, "node installer.js");
          if (pid === 6000) return info(6000, 4242, "/bin/bash", true);
          return undefined;
        },
      }),
    ).toMatchObject({ running: false, reason: "stopped" });

    expect(
      inspectOpenCodeRunning({
        stateDir: emptyState,
        selfPid: 200,
        readProcess: (pid) => info(pid, pid - 1, "/bin/bash"),
      }),
    ).toMatchObject({ running: false, reason: "stopped" });

    const stateDir = await stateDirWith(JSON.stringify({ pid: 4242 }));
    expect(
      inspectOpenCodeRunning({
        stateDir,
        isPidRunning: () => true,
        readProcess: (pid) => {
          if (pid === 4242) return info(4242, 0, SERVICE_COMMAND);
          return undefined;
        },
      }),
    ).toMatchObject({ running: true, reason: "service", pid: 4242 });
    expect(
      inspectOpenCodeRunning({
        stateDir,
        isPidRunning: () => true,
        readProcess: (pid) => {
          if (pid === 4242) return info(4242, 4242, SERVICE_COMMAND);
          return undefined;
        },
      }),
    ).toMatchObject({ running: true, reason: "service", pid: 4242 });
  });

  it("returns inside-OpenCode results for invalid, stale and vanished state", async () => {
    const insideChain = (pid: number): ProcessInfo | undefined => {
      if (pid === 7000) return info(7000, 6000, "node installer.js");
      if (pid === 6000) return info(6000, 1, SERVICE_COMMAND);
      return undefined;
    };

    const invalidState = await stateDirWith(JSON.stringify({ pid: "bad" }));
    expect(
      inspectOpenCodeRunning({ stateDir: invalidState, selfPid: 7000, readProcess: insideChain }),
    ).toMatchObject({
      running: true,
      reason: "inside-opencode",
      insideOpenCodePid: 6000,
    });

    const liveState = await stateDirWith(JSON.stringify({ pid: 4242 }));
    expect(
      inspectOpenCodeRunning({
        stateDir: liveState,
        selfPid: 7000,
        isPidRunning: () => false,
        readProcess: insideChain,
      }),
    ).toMatchObject({
      running: true,
      reason: "inside-opencode",
      pid: 4242,
      insideOpenCodePid: 6000,
    });

    expect(
      inspectOpenCodeRunning({
        stateDir: liveState,
        selfPid: 7000,
        isPidRunning: () => true,
        readProcess: (pid) => {
          if (pid === 4242) return info(4242, 1, "/usr/bin/python3 script.py");
          return insideChain(pid);
        },
      }),
    ).toMatchObject({
      running: true,
      reason: "inside-opencode",
      pid: 4242,
      insideOpenCodePid: 6000,
    });

    let checks = 0;
    expect(
      inspectOpenCodeRunning({
        stateDir: liveState,
        selfPid: 7000,
        isPidRunning: () => {
          checks += 1;
          return checks === 1;
        },
        readProcess: (pid) => (pid === 4242 ? undefined : insideChain(pid)),
      }),
    ).toMatchObject({
      running: true,
      reason: "inside-opencode",
      pid: 4242,
      insideOpenCodePid: 6000,
    });
  });

  it("falls back to the environment state directory", async () => {
    const stateDir = await stateDirWith(null);
    process.env.OPENCODE_STATE_DIR = stateDir;
    expect(inspectOpenCodeRunning()).toEqual({ running: false, reason: "stopped" });
  });
});
