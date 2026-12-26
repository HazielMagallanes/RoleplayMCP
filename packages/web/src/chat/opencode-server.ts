import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { accessSync, constants, statSync } from "node:fs";
import { delimiter, dirname, join, resolve } from "node:path";
import { findFreePort } from "@roleplay/core";
import { ChatUnavailableError } from "./errors.js";
import { OpenCodeClient, type OpenCodeConnection } from "./opencode-client.js";

const STARTUP_TIMEOUT_MS = 15_000;
const STOP_TIMEOUT_MS = 2_000;
const STARTUP_POLL_MS = 100;

export interface OpenCodeServerOptions {
  cwd: string;
  env?: NodeJS.ProcessEnv;
  binary?: string;
  startupTimeoutMs?: number;
  stopTimeoutMs?: number;
  findPort?: () => Promise<number>;
}

function isExecutableFile(path: string, platform: NodeJS.Platform): boolean {
  try {
    if (!statSync(path).isFile()) return false;
    if (platform === "win32") return true;
    accessSync(path, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

function defaultCommonDirectories(env: NodeJS.ProcessEnv, platform: NodeJS.Platform): string[] {
  const home = env.HOME ?? env.USERPROFILE;
  const directories = [
    ...(home ? [join(home, ".opencode", "bin"), join(home, ".local", "bin")] : []),
    ...(platform === "win32" && env.LOCALAPPDATA
      ? [join(env.LOCALAPPDATA, "Programs", "opencode"), join(env.LOCALAPPDATA, "opencode", "bin")]
      : []),
    "/usr/local/bin",
    "/usr/bin",
    "/opt/homebrew/bin",
  ];
  return directories.map((directory) => resolve(directory));
}

export function locateOpenCodeBinary(
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform,
  commonDirectories?: string[],
): string {
  const override = env.ROLEPLAY_OPENCODE_BIN?.trim();
  if (override) {
    if (isExecutableFile(override, platform)) return override;
    throw new ChatUnavailableError("ROLEPLAY_OPENCODE_BIN does not point to an executable file.");
  }
  const names = platform === "win32" ? ["opencode.exe", "opencode.cmd", "opencode"] : ["opencode"];
  const pathDirectories = (env.PATH ?? "").split(delimiter).filter(Boolean);
  const directories = [
    ...pathDirectories,
    ...(commonDirectories ?? defaultCommonDirectories(env, platform)),
  ];
  const seen = new Set<string>();
  for (const directory of directories) {
    const resolved = resolve(directory);
    if (seen.has(resolved)) continue;
    seen.add(resolved);
    for (const name of names) {
      const candidate = join(resolved, name);
      if (isExecutableFile(candidate, platform)) return candidate;
    }
  }
  throw new ChatUnavailableError(
    "OpenCode CLI was not found. Install OpenCode or set ROLEPLAY_OPENCODE_BIN.",
  );
}

function delay(ms: number): Promise<void> {
  return new Promise((resolveDelay) => {
    setTimeout(resolveDelay, ms);
  });
}

export class OpenCodeServer {
  private child: ReturnType<typeof spawn> | undefined;
  private connection: OpenCodeConnection | undefined;
  private starting: Promise<OpenCodeConnection> | undefined;

  constructor(private readonly options: OpenCodeServerOptions) {}

  async ensureStarted(): Promise<OpenCodeConnection> {
    if (this.connection) return this.connection;
    if (this.starting) return this.starting;
    this.starting = this.start();
    try {
      return await this.starting;
    } finally {
      this.starting = undefined;
    }
  }

  private async start(): Promise<OpenCodeConnection> {
    const env = this.options.env ?? process.env;
    const binary = this.options.binary ?? locateOpenCodeBinary(env, process.platform);
    const port = await (this.options.findPort ?? findFreePort)();
    const password = randomBytes(24).toString("base64url");
    const baseUrl = `http://127.0.0.1:${port}`;
    const childEnv: NodeJS.ProcessEnv = {
      ...env,
      OPENCODE_PASSWORD: password,
      OPENCODE_SERVER_PASSWORD: password,
    };
    delete childEnv.ROLEPLAY_API_TOKEN;
    let failure: string | undefined;
    const child = spawn(binary, ["serve", "--hostname", "127.0.0.1", "--port", String(port)], {
      cwd: this.options.cwd,
      env: childEnv,
      stdio: "ignore",
      windowsHide: true,
    });
    this.child = child;
    child.once("error", () => {
      failure = "OpenCode could not be started.";
      this.child = undefined;
    });
    child.once("exit", () => {
      if (this.child === child) {
        this.child = undefined;
        this.connection = undefined;
      }
      failure = "OpenCode exited before becoming ready.";
    });
    const client = new OpenCodeClient({ baseUrl, password });
    const deadline = Date.now() + (this.options.startupTimeoutMs ?? STARTUP_TIMEOUT_MS);
    try {
      for (;;) {
        if (failure) throw new ChatUnavailableError(failure);
        try {
          await client.info(1_000);
          const connection = { baseUrl, password };
          this.connection = connection;
          return connection;
        } catch {
          if (Date.now() >= deadline) {
            throw new ChatUnavailableError("Timed out waiting for OpenCode to start.");
          }
        }
        await delay(STARTUP_POLL_MS);
      }
    } catch (error) {
      await this.stop();
      throw error;
    }
  }

  async stop(): Promise<void> {
    const child = this.child;
    this.child = undefined;
    this.connection = undefined;
    if (!child) return;
    const exited = new Promise<void>((resolveExit) => {
      child.once("exit", () => resolveExit());
    });
    child.kill("SIGTERM");
    const graceful = await Promise.race([
      exited.then(() => true),
      new Promise<boolean>((resolveTimeout) => {
        const timer = setTimeout(
          () => resolveTimeout(false),
          this.options.stopTimeoutMs ?? STOP_TIMEOUT_MS,
        );
        timer.unref?.();
      }),
    ]);
    if (!graceful) {
      child.kill("SIGKILL");
      await exited;
    }
  }
}

export function chatWorkspaceDirectory(importDir: string): string {
  return dirname(dirname(resolve(importDir)));
}
