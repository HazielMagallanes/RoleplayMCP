import { spawn } from "node:child_process";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  findFreePort,
  localDatabaseStatus,
  preparePackagedRuntime,
  resolveRuntimeDataDir,
  stopLocalDatabase,
} from "@roleplay/core";
import {
  applyInstallPlan,
  buildInstallPlan,
  formatOpenCodeRunningError,
  inspectOpenCodeRunning,
  resolveConfigDir,
} from "./installer.js";

export interface CliIO {
  out: (message: string) => void;
  err: (message: string) => void;
}

const defaultIO: CliIO = {
  out: (message) => process.stdout.write(message),
  err: (message) => process.stderr.write(message),
};

const HELP = `RoleplayMCP

Usage:
  roleplaymcp setup [--config-dir=<path>] [--state-dir=<path>] [--data-dir=<path>] [--with-plugin] [--force-running]
  roleplaymcp start [--data-dir=<path>]
  roleplaymcp web [--data-dir=<path>] [--port=<port>] [--open]
  roleplaymcp stop [--data-dir=<path>]
  roleplaymcp status [--data-dir=<path>]
  roleplaymcp uninstall [--config-dir=<path>] [--state-dir=<path>] [--data-dir=<path>] [--force-running]
  roleplaymcp help
`;

function appRoot(): string {
  return resolve(dirname(fileURLToPath(import.meta.url)), "../..");
}

function flagValue(args: string[], name: string): string | undefined {
  const prefix = `--${name}=`;
  return args.find((argument) => argument.startsWith(prefix))?.slice(prefix.length);
}

function dataDirFrom(args: string[], env: NodeJS.ProcessEnv): string {
  const value = flagValue(args, "data-dir");
  return resolve(value ?? resolveRuntimeDataDir(env));
}

function parsePort(value: string): number {
  const port = Number(value);
  if (!Number.isInteger(port) || port < 1 || port > 65_535) {
    throw new Error(`Invalid port "${value}"; expected an integer from 1 to 65535.`);
  }
  return port;
}

export function desktopBinaryPath(
  root: string,
  platform: NodeJS.Platform = process.platform,
): string {
  if (platform === "darwin") {
    return join(root, "desktop", "RoleplayMCP.app", "Contents", "MacOS", "RoleplayMCP");
  }
  if (platform === "win32") return join(root, "desktop", "RoleplayMCP.exe");
  return join(root, "desktop", "RoleplayMCP");
}

export function formatCliError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function ensureOpenCodeStopped(args: string[]): void {
  const forceRunning = args.includes("--force-running");
  const running = inspectOpenCodeRunning({
    stateDir: flagValue(args, "state-dir"),
    selfPid: process.pid,
  });
  if (!forceRunning && running.running) {
    throw new Error(formatOpenCodeRunningError(running));
  }
}

async function setup(args: string[], env: NodeJS.ProcessEnv, io: CliIO): Promise<void> {
  const root = appRoot();
  const dataDir = dataDirFrom(args, env);
  const migrationsFolder = join(root, "packages", "core", "drizzle");
  const configDir = resolveConfigDir(flagValue(args, "config-dir"));
  const withPlugin = args.includes("--with-plugin");
  ensureOpenCodeStopped(args);

  await preparePackagedRuntime({ env, dataDir, migrationsFolder });
  // TODO(agents): configure Claude Code, Codex CLI, Cursor and Windsurf here alongside OpenCode.
  const plan = await buildInstallPlan({
    repoRoot: root,
    configDir,
    withPlugin,
    nodePath: process.execPath,
    runtimeEnv: {
      ROLEPLAY_PACKAGED: "1",
      ROLEPLAY_DATA_DIR: dataDir,
      ROLEPLAY_MIGRATIONS_DIR: migrationsFolder,
    },
  });
  // Running state was checked above; apply the plan without a second racy probe.
  const result = await applyInstallPlan(plan, { forceRunning: true });
  io.out(
    [
      "RoleplayMCP is ready for OpenCode.",
      `Data: ${dataDir}`,
      `Config: ${plan.configFile} (${plan.configChanged ? "updated" : "unchanged"})`,
      `Agent files written: ${result.written.length}`,
      "Quit OpenCode, reopen it, choose the Roleplay agent, and run /roleplay:new_campaign.",
      "",
    ].join("\n"),
  );
}

async function startDesktop(args: string[], env: NodeJS.ProcessEnv, io: CliIO): Promise<number> {
  const root = appRoot();
  const dataDir = dataDirFrom(args, env);
  const executable = desktopBinaryPath(root);
  io.out("Starting the RoleplayMCP desktop app...\n");
  const child = spawn(executable, [], {
    cwd: root,
    stdio: "ignore",
    detached: true,
    env: {
      ...env,
      ROLEPLAY_PACKAGED: "1",
      ROLEPLAY_DATA_DIR: dataDir,
      ROLEPLAY_MIGRATIONS_DIR: join(root, "packages", "core", "drizzle"),
    },
  });
  return new Promise((resolveExit) => {
    child.once("error", (error) => {
      io.err(`RoleplayMCP desktop app failed to start: ${error.message}\n`);
      resolveExit(1);
    });
    child.once("spawn", () => {
      child.unref();
      resolveExit(0);
    });
  });
}

async function startWeb(args: string[], env: NodeJS.ProcessEnv, io: CliIO): Promise<number> {
  const root = appRoot();
  const dataDir = dataDirFrom(args, env);
  const portValue = flagValue(args, "port") ?? env.ROLEPLAY_WEB_PORT;
  const port = portValue ? parsePort(portValue) : await findFreePort();
  const host = env.ROLEPLAY_WEB_HOST ?? "127.0.0.1";
  const url = `http://${host}:${port}`;
  io.out(`Starting RoleplayMCP web at ${url}\n`);
  const child = spawn(process.execPath, [join(root, "packages", "web", "dist", "index.js")], {
    cwd: root,
    stdio: "inherit",
    env: {
      ...env,
      ROLEPLAY_PACKAGED: "1",
      ROLEPLAY_DESKTOP: "0",
      ROLEPLAY_DATA_DIR: dataDir,
      ROLEPLAY_MIGRATIONS_DIR: join(root, "packages", "core", "drizzle"),
      ROLEPLAY_WEB_PORT: String(port),
      ROLEPLAY_OPEN_BROWSER: args.includes("--open") ? "1" : "0",
    },
  });
  return new Promise((resolveExit) => {
    child.once("exit", (code) => resolveExit(code ?? 1));
    child.once("error", (error) => {
      io.err(`RoleplayMCP web failed to start: ${error.message}\n`);
      resolveExit(1);
    });
  });
}

async function stop(args: string[], env: NodeJS.ProcessEnv, io: CliIO): Promise<void> {
  const stopped = await stopLocalDatabase(dataDirFrom(args, env));
  io.out(
    stopped
      ? "RoleplayMCP local database stopped.\n"
      : "RoleplayMCP local database was not running.\n",
  );
}

async function status(args: string[], env: NodeJS.ProcessEnv, io: CliIO): Promise<void> {
  const result = await localDatabaseStatus(dataDirFrom(args, env));
  if (result.state === "running") {
    io.out(`RoleplayMCP database: running on 127.0.0.1:${result.port}\nData: ${result.dataDir}\n`);
  } else if (result.state === "stopped") {
    io.out(`RoleplayMCP database: stopped\nData: ${result.dataDir}\n`);
  } else {
    io.out(`RoleplayMCP database: not initialized\nData: ${result.dataDir}\n`);
  }
}

async function uninstall(args: string[], env: NodeJS.ProcessEnv, io: CliIO): Promise<void> {
  const root = appRoot();
  const dataDir = dataDirFrom(args, env);
  const configDir = resolveConfigDir(flagValue(args, "config-dir"));
  ensureOpenCodeStopped(args);
  const stopped = await stopLocalDatabase(dataDir);
  const plan = await buildInstallPlan({
    repoRoot: root,
    configDir,
    uninstall: true,
  });
  await applyInstallPlan(plan, { forceRunning: true });
  io.out(
    [
      `RoleplayMCP removed from OpenCode (${plan.configFile}).`,
      stopped
        ? "RoleplayMCP local database stopped."
        : "RoleplayMCP local database was not running.",
      `Local campaign data was preserved at ${dataDir}.`,
      "",
    ].join("\n"),
  );
}

export async function runCli(
  argv: string[],
  env: NodeJS.ProcessEnv = process.env,
  io: CliIO = defaultIO,
): Promise<number> {
  const command = argv[0];
  const args = argv.slice(1);
  try {
    if (command === undefined || command === "help" || command === "--help") {
      io.out(HELP);
      return 0;
    }
    if (command === "setup") {
      await setup(args, env, io);
      return 0;
    }
    if (command === "start") {
      return await startDesktop(args, env, io);
    }
    if (command === "web") {
      return await startWeb(args, env, io);
    }
    if (command === "stop") {
      await stop(args, env, io);
      return 0;
    }
    if (command === "status") {
      await status(args, env, io);
      return 0;
    }
    if (command === "uninstall") {
      await uninstall(args, env, io);
      return 0;
    }
    io.err(`Unknown command: ${command}\n${HELP}`);
    return 1;
  } catch (error) {
    io.err(`RoleplayMCP: ${formatCliError(error)}\n`);
    return 1;
  }
}

/* v8 ignore start -- Process-only CLI wiring; behavior is covered by cli.test.ts. */
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = await runCli(process.argv.slice(2));
}
/* v8 ignore stop */
