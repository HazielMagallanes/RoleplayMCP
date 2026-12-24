import { execFile } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, open, readFile, rm, stat, writeFile } from "node:fs/promises";
import { createServer, type AddressInfo } from "node:net";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { promisify } from "node:util";
import postgres from "postgres";
import { runMigrations } from "./db/migrate.js";
import { createLogger } from "./logger.js";

const execFileAsync = promisify(execFile);

const EMBEDDED_POSTGRES_MODULES: Record<string, string> = {
  "darwin-arm64": "@embedded-postgres/darwin-arm64",
  "darwin-x64": "@embedded-postgres/darwin-x64",
  "linux-arm64": "@embedded-postgres/linux-arm64",
  "linux-x64": "@embedded-postgres/linux-x64",
  "win32-x64": "@embedded-postgres/windows-x64",
};

export interface EmbeddedPostgresBinaries {
  initdb: string;
  pg_ctl: string;
  postgres: string;
}

export interface LocalDatabaseRuntime {
  version: 1;
  port: number;
  user: string;
  password: string;
  database: string;
  databaseUrl: string;
}

export interface LocalDatabaseDependencies {
  platform?: NodeJS.Platform;
  arch?: string;
  binaries?: EmbeddedPostgresBinaries;
  runCommand?: (
    command: string,
    args: string[],
    options?: { env?: NodeJS.ProcessEnv },
  ) => Promise<void>;
  probe?: (url: string) => Promise<boolean>;
  findPort?: () => Promise<number>;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
  lockTimeoutMs?: number;
  lockStaleMs?: number;
}

export interface EnsureLocalDatabaseOptions {
  dataDir: string;
  deps?: LocalDatabaseDependencies;
}

export interface LocalDatabaseResult {
  dataDir: string;
  databaseUrl: string;
  port: number;
  started: boolean;
}

export type LocalDatabaseState = "uninitialized" | "running" | "stopped";

export interface LocalDatabaseStatus {
  dataDir: string;
  state: LocalDatabaseState;
  port?: number;
  databaseUrl?: string;
}

export interface PackagedRuntimeOptions {
  env?: NodeJS.ProcessEnv;
  dataDir?: string;
  migrationsFolder?: string;
  localDatabase?: (options: EnsureLocalDatabaseOptions) => Promise<LocalDatabaseResult>;
  migrate?: typeof runMigrations;
}

export interface PackagedRuntimeResult {
  dataDir: string;
  postgresDir: string;
  databaseUrl: string;
  mediaDir: string;
  importDir: string;
  started: boolean;
}

function homeDirectory(env: NodeJS.ProcessEnv): string {
  return env.HOME ?? env.USERPROFILE ?? homedir();
}

export function resolveRuntimeDataDir(
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform,
): string {
  const override = env.ROLEPLAY_DATA_DIR?.trim();
  if (override) return resolve(override);
  const home = homeDirectory(env);
  if (platform === "win32") {
    return join(env.LOCALAPPDATA ?? join(home, "AppData", "Local"), "RoleplayMCP", "data");
  }
  if (platform === "darwin") {
    return join(home, "Library", "Application Support", "RoleplayMCP", "data");
  }
  return join(env.XDG_DATA_HOME ?? join(home, ".local", "share"), "roleplaymcp", "data");
}

export async function loadEmbeddedPostgresBinaries(
  platform: NodeJS.Platform = process.platform,
  arch: string = process.arch,
  importer: (specifier: string) => Promise<EmbeddedPostgresBinaries> = (specifier) =>
    import(specifier) as Promise<EmbeddedPostgresBinaries>,
): Promise<EmbeddedPostgresBinaries> {
  const moduleName = EMBEDDED_POSTGRES_MODULES[`${platform}-${arch}`];
  if (!moduleName) {
    throw new Error(
      `RoleplayMCP's bundled database does not support ${platform}-${arch}. Supported targets: ${Object.keys(EMBEDDED_POSTGRES_MODULES).join(", ")}.`,
    );
  }
  return importer(moduleName);
}

async function defaultRunCommand(
  command: string,
  args: string[],
  options: { env?: NodeJS.ProcessEnv } = {},
): Promise<void> {
  await execFileAsync(command, args, {
    timeout: 120_000,
    windowsHide: true,
    maxBuffer: 4 * 1024 * 1024,
    env: { ...process.env, ...options.env },
  });
}

export async function probeDatabase(databaseUrl: string): Promise<boolean> {
  const client = postgres(databaseUrl, {
    max: 1,
    connect_timeout: 2,
    idle_timeout: 1,
  });
  try {
    await client`select 1`;
    return true;
  } catch {
    return false;
  } finally {
    await client.end({ timeout: 1 });
  }
}

export async function findFreePort(): Promise<number> {
  return new Promise((resolvePort, reject) => {
    const server = createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address() as AddressInfo;
      server.close(() => resolvePort(address.port));
    });
  });
}

function databaseUrlFor(runtime: Omit<LocalDatabaseRuntime, "databaseUrl">): string {
  return `postgresql://${encodeURIComponent(runtime.user)}:${encodeURIComponent(runtime.password)}@127.0.0.1:${runtime.port}/${runtime.database}`;
}

function createRuntime(port: number, password: string): LocalDatabaseRuntime {
  const base = { version: 1 as const, port, user: "roleplay", password, database: "postgres" };
  return { ...base, databaseUrl: databaseUrlFor(base) };
}

function runtimeConfigPath(dataDir: string): string {
  return join(dataDir, "runtime.json");
}

async function readRuntimeConfig(dataDir: string): Promise<LocalDatabaseRuntime | null> {
  try {
    return JSON.parse(await readFile(runtimeConfigPath(dataDir), "utf8")) as LocalDatabaseRuntime;
  } catch {
    return null;
  }
}

async function writeRuntimeConfig(dataDir: string, runtime: LocalDatabaseRuntime): Promise<void> {
  await mkdir(dataDir, { recursive: true });
  await writeFile(runtimeConfigPath(dataDir), `${JSON.stringify(runtime, null, 2)}\n`, {
    mode: 0o600,
  });
}

async function ensureRuntimeConfig(
  dataDir: string,
  deps: ResolvedDeps,
): Promise<LocalDatabaseRuntime> {
  const existing = await readRuntimeConfig(dataDir);
  if (existing) return existing;
  const runtime = createRuntime(await deps.findPort(), randomBytes(24).toString("base64url"));
  await writeRuntimeConfig(dataDir, runtime);
  return runtime;
}

type ResolvedDeps = {
  platform: NodeJS.Platform;
  arch: string;
  binaries: EmbeddedPostgresBinaries;
  runCommand: NonNullable<LocalDatabaseDependencies["runCommand"]>;
  probe: NonNullable<LocalDatabaseDependencies["probe"]>;
  findPort: NonNullable<LocalDatabaseDependencies["findPort"]>;
  sleep: NonNullable<LocalDatabaseDependencies["sleep"]>;
  now: NonNullable<LocalDatabaseDependencies["now"]>;
  lockTimeoutMs: number;
  lockStaleMs: number;
};

async function resolveDeps(input: LocalDatabaseDependencies): Promise<ResolvedDeps> {
  const platform = input.platform ?? process.platform;
  const arch = input.arch ?? process.arch;
  return {
    platform,
    arch,
    binaries: input.binaries ?? (await loadEmbeddedPostgresBinaries(platform, arch)),
    runCommand: input.runCommand ?? defaultRunCommand,
    probe: input.probe ?? probeDatabase,
    findPort: input.findPort ?? findFreePort,
    sleep: input.sleep ?? ((ms) => new Promise((resolveSleep) => setTimeout(resolveSleep, ms))),
    now: input.now ?? Date.now,
    lockTimeoutMs: input.lockTimeoutMs ?? 30_000,
    lockStaleMs: input.lockStaleMs ?? 120_000,
  };
}

async function runPostgresCommand(
  command: string,
  args: string[],
  deps: ResolvedDeps,
): Promise<void> {
  try {
    await deps.runCommand(command, args, { env: { LC_MESSAGES: "C" } });
  } catch (error) {
    throw new Error(`PostgreSQL command failed (${command}): ${String(error)}`, { cause: error });
  }
}

async function acquireStartupLock(
  dataDir: string,
  deps: ResolvedDeps,
): Promise<() => Promise<void>> {
  const lockPath = join(dataDir, "database.lock");
  const deadline = deps.now() + deps.lockTimeoutMs;
  for (;;) {
    try {
      const handle = await open(lockPath, "wx", 0o600);
      await handle.writeFile(`${process.pid}\n`);
      await handle.close();
      return async () => {
        await rm(lockPath, { force: true });
      };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
      let info;
      try {
        info = await stat(lockPath);
      } catch (statError) {
        if ((statError as NodeJS.ErrnoException).code !== "ENOENT") throw statError;
        await rm(lockPath, { recursive: true, force: true });
        continue;
      }
      if (deps.now() - info.mtimeMs > deps.lockStaleMs) {
        await rm(lockPath, { force: true });
        continue;
      }
      if (deps.now() >= deadline) {
        throw new Error(
          "Timed out waiting for another RoleplayMCP process to finish starting the local database.",
          { cause: error },
        );
      }
      await deps.sleep(200);
    }
  }
}

async function initializeCluster(
  dataDir: string,
  pgDataDir: string,
  runtime: LocalDatabaseRuntime,
  deps: ResolvedDeps,
): Promise<void> {
  const passwordFile = join(dataDir, `initdb-password-${process.pid}`);
  await rm(pgDataDir, { recursive: true, force: true });
  await writeFile(passwordFile, `${runtime.password}\n`, { mode: 0o600 });
  try {
    await runPostgresCommand(
      deps.binaries.initdb,
      [
        "-D",
        pgDataDir,
        "-U",
        runtime.user,
        "--auth-host=scram-sha-256",
        "--auth-local=trust",
        "--encoding=UTF8",
        "--locale=C",
        "--pwfile",
        passwordFile,
      ],
      deps,
    );
  } finally {
    await rm(passwordFile, { force: true });
  }
}

async function startCluster(
  dataDir: string,
  pgDataDir: string,
  runtime: LocalDatabaseRuntime,
  deps: ResolvedDeps,
): Promise<void> {
  const logPath = join(dataDir, "postgres.log");
  await runPostgresCommand(
    deps.binaries.pg_ctl,
    ["-D", pgDataDir, "-l", logPath, "-o", `-h 127.0.0.1 -p ${runtime.port}`, "-w", "start"],
    deps,
  );
}

async function waitForDatabase(databaseUrl: string, deps: ResolvedDeps): Promise<boolean> {
  for (let attempt = 0; attempt < 30; attempt += 1) {
    if (await deps.probe(databaseUrl)) return true;
    await deps.sleep(250);
  }
  return false;
}

export async function ensureLocalDatabase(
  options: EnsureLocalDatabaseOptions,
): Promise<LocalDatabaseResult> {
  const dataDir = resolve(options.dataDir);
  await mkdir(dataDir, { recursive: true });
  const deps = await resolveDeps(options.deps ?? {});
  let runtime = await ensureRuntimeConfig(dataDir, deps);
  if (await deps.probe(runtime.databaseUrl)) {
    return { dataDir, databaseUrl: runtime.databaseUrl, port: runtime.port, started: false };
  }
  const release = await acquireStartupLock(dataDir, deps);
  try {
    if (await deps.probe(runtime.databaseUrl)) {
      return { dataDir, databaseUrl: runtime.databaseUrl, port: runtime.port, started: false };
    }
    const pgDataDir = join(dataDir, "postgres");
    if (!existsSync(join(pgDataDir, "PG_VERSION"))) {
      await initializeCluster(dataDir, pgDataDir, runtime, deps);
    }
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        await startCluster(dataDir, pgDataDir, runtime, deps);
        break;
      } catch (error) {
        if (attempt === 1) throw error;
        runtime = { ...runtime, ...createRuntime(await deps.findPort(), runtime.password) };
        await writeRuntimeConfig(dataDir, runtime);
      }
    }
    if (!(await waitForDatabase(runtime.databaseUrl, deps))) {
      throw new Error(
        "The bundled PostgreSQL server did not become ready. Check the RoleplayMCP data directory log.",
      );
    }
    return { dataDir, databaseUrl: runtime.databaseUrl, port: runtime.port, started: true };
  } finally {
    await release();
  }
}

export async function stopLocalDatabase(
  dataDir: string,
  depsInput: LocalDatabaseDependencies = {},
): Promise<boolean> {
  const runtime = await readRuntimeConfig(dataDir);
  const pgDataDir = join(dataDir, "postgres");
  if (!runtime || !existsSync(join(pgDataDir, "PG_VERSION"))) return false;
  const deps = await resolveDeps(depsInput);
  if (!(await deps.probe(runtime.databaseUrl))) return false;
  await runPostgresCommand(
    deps.binaries.pg_ctl,
    ["-D", pgDataDir, "-m", "fast", "-w", "stop"],
    deps,
  );
  return true;
}

export async function localDatabaseStatus(
  dataDir: string,
  depsInput: LocalDatabaseDependencies = {},
): Promise<LocalDatabaseStatus> {
  const resolvedDir = resolve(dataDir);
  const runtime = await readRuntimeConfig(resolvedDir);
  if (!runtime || !existsSync(join(resolvedDir, "postgres", "PG_VERSION"))) {
    return { dataDir: resolvedDir, state: "uninitialized" };
  }
  const deps = await resolveDeps(depsInput);
  if (await deps.probe(runtime.databaseUrl)) {
    return {
      dataDir: resolvedDir,
      state: "running",
      port: runtime.port,
      databaseUrl: runtime.databaseUrl,
    };
  }
  return { dataDir: resolvedDir, state: "stopped", port: runtime.port };
}

export async function preparePackagedRuntime(
  options: PackagedRuntimeOptions = {},
): Promise<PackagedRuntimeResult> {
  const env = options.env ?? process.env;
  const dataDir = resolve(options.dataDir ?? resolveRuntimeDataDir(env));
  const migrationsFolder = options.migrationsFolder ?? env.ROLEPLAY_MIGRATIONS_DIR;
  if (!migrationsFolder) {
    throw new Error("ROLEPLAY_MIGRATIONS_DIR is required for the packaged RoleplayMCP runtime.");
  }
  const mediaDir = join(dataDir, "media");
  const importDir = join(dataDir, "imports");
  await mkdir(mediaDir, { recursive: true });
  await mkdir(importDir, { recursive: true });
  const ensure = options.localDatabase ?? ensureLocalDatabase;
  const database = await ensure({ dataDir });
  const migrate = options.migrate ?? runMigrations;
  await migrate({
    databaseUrl: database.databaseUrl,
    migrationsFolder,
    logger: createLogger(env.LOG_LEVEL ?? "silent", 2),
  });
  env.DATABASE_URL = database.databaseUrl;
  env.ROLEPLAY_MEDIA_DIR = mediaDir;
  env.ROLEPLAY_IMPORT_DIR = importDir;
  return {
    dataDir,
    postgresDir: join(dataDir, "postgres"),
    databaseUrl: database.databaseUrl,
    mediaDir,
    importDir,
    started: database.started,
  };
}
