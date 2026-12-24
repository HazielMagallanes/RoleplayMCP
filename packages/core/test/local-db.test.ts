import { chmod, mkdir, mkdtemp, readFile, rm, symlink, utimes, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  ensureLocalDatabase,
  loadEmbeddedPostgresBinaries,
  localDatabaseStatus,
  preparePackagedRuntime,
  probeDatabase,
  resolveRuntimeDataDir,
  stopLocalDatabase,
  type EmbeddedPostgresBinaries,
  type LocalDatabaseDependencies,
  type LocalDatabaseRuntime,
} from "../src/local-db.js";

const bins: EmbeddedPostgresBinaries = {
  initdb: "/fake/initdb",
  pg_ctl: "/fake/pg_ctl",
  postgres: "/fake/postgres",
};

const tempDirs: string[] = [];

async function tempDir(prefix = "roleplay-local-db-"): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

function runtime(port = 55432, password = "local-password"): LocalDatabaseRuntime {
  return {
    version: 1,
    port,
    user: "roleplay",
    password,
    database: "postgres",
    databaseUrl: `postgresql://roleplay:${encodeURIComponent(password)}@127.0.0.1:${port}/postgres`,
  };
}

async function writeRuntime(
  dataDir: string,
  value: LocalDatabaseRuntime = runtime(),
): Promise<void> {
  await mkdir(dataDir, { recursive: true });
  await writeFile(join(dataDir, "runtime.json"), `${JSON.stringify(value)}\n`);
}

async function markCluster(dataDir: string): Promise<void> {
  await mkdir(join(dataDir, "postgres"), { recursive: true });
  await writeFile(join(dataDir, "postgres", "PG_VERSION"), "18\n");
}

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    await chmod(dir, 0o700).catch(() => undefined);
    await rm(dir, { recursive: true, force: true });
  }
});

describe("runtime data directory and bundled binaries", () => {
  it("resolves per-platform data directories with overrides and home fallbacks", () => {
    expect(resolveRuntimeDataDir({ ROLEPLAY_DATA_DIR: "  /tmp/custom-data " }, "linux")).toBe(
      resolve("/tmp/custom-data"),
    );
    expect(resolveRuntimeDataDir({ HOME: "/home/player" }, "linux")).toBe(
      join("/home/player", ".local", "share", "roleplaymcp", "data"),
    );
    expect(
      resolveRuntimeDataDir({ HOME: "/home/player", XDG_DATA_HOME: "/xdg-data" }, "linux"),
    ).toBe(join("/xdg-data", "roleplaymcp", "data"));
    expect(resolveRuntimeDataDir({ USERPROFILE: "C:\\Users\\player" }, "win32")).toBe(
      join("C:\\Users\\player", "AppData", "Local", "RoleplayMCP", "data"),
    );
    expect(
      resolveRuntimeDataDir(
        { USERPROFILE: "C:\\Users\\player", LOCALAPPDATA: "C:\\LocalData" },
        "win32",
      ),
    ).toBe(join("C:\\LocalData", "RoleplayMCP", "data"));
    expect(resolveRuntimeDataDir({ HOME: "/Users/player" }, "darwin")).toBe(
      join("/Users/player", "Library", "Application Support", "RoleplayMCP", "data"),
    );
    expect(resolveRuntimeDataDir({}, "linux")).toBe(
      join(homedir(), ".local", "share", "roleplaymcp", "data"),
    );
  });

  it("loads the matching platform binary package and rejects unsupported targets", async () => {
    const importer = vi.fn(async () => bins);
    const cases: Array<[NodeJS.Platform, string, string]> = [
      ["darwin", "arm64", "@embedded-postgres/darwin-arm64"],
      ["darwin", "x64", "@embedded-postgres/darwin-x64"],
      ["linux", "arm64", "@embedded-postgres/linux-arm64"],
      ["linux", "x64", "@embedded-postgres/linux-x64"],
      ["win32", "x64", "@embedded-postgres/windows-x64"],
    ];
    for (const [platform, arch, specifier] of cases) {
      await expect(loadEmbeddedPostgresBinaries(platform, arch, importer)).resolves.toEqual(bins);
      expect(importer).toHaveBeenLastCalledWith(specifier);
    }
    await expect(loadEmbeddedPostgresBinaries("linux", "ia32", importer)).rejects.toThrow(
      /does not support linux-ia32/,
    );
    const packagedBinaries = await loadEmbeddedPostgresBinaries();
    expect(packagedBinaries.initdb).toContain("initdb");
    expect(packagedBinaries.pg_ctl).toContain("pg_ctl");
  });

  it("probes an unreachable database without throwing", async () => {
    await expect(probeDatabase("postgresql://roleplay:secret@127.0.0.1:1/postgres")).resolves.toBe(
      false,
    );
  });
});

describe("ensuring the local database", () => {
  it("initializes and starts a fresh cluster, using defaults for optional dependencies", async () => {
    const dataDir = await tempDir();
    const pgDataDir = join(dataDir, "postgres");
    let running = false;
    let probesAfterStart = 0;
    const commands: Array<{ command: string; args: string[] }> = [];
    const deps: LocalDatabaseDependencies = {
      binaries: bins,
      runCommand: async (command, args) => {
        commands.push({ command, args });
        if (command === bins.initdb) {
          await mkdir(pgDataDir, { recursive: true });
          await writeFile(join(pgDataDir, "PG_VERSION"), "18\n");
        }
        if (command === bins.pg_ctl) running = true;
      },
      probe: async () => {
        if (!running) return false;
        probesAfterStart += 1;
        return probesAfterStart >= 2;
      },
      findPort: async () => 56123,
    };

    const result = await ensureLocalDatabase({ dataDir, deps });

    expect(result).toMatchObject({ dataDir, port: 56123, started: true });
    expect(result.databaseUrl).toContain("@127.0.0.1:56123/postgres");
    expect(commands[0]?.command).toBe(bins.initdb);
    expect(commands[0]?.args).toContain("--auth-host=scram-sha-256");
    expect(commands[1]?.command).toBe(bins.pg_ctl);
    expect(commands[1]?.args).toContain("-h 127.0.0.1 -p 56123");
    const saved = JSON.parse(
      await readFile(join(dataDir, "runtime.json"), "utf8"),
    ) as LocalDatabaseRuntime;
    expect(saved.version).toBe(1);
    expect(saved.port).toBe(56123);
  });

  it("reuses a configured and already running database without starting another process", async () => {
    const dataDir = await tempDir();
    await writeRuntime(dataDir, runtime(55433));
    const runCommand = vi.fn(async () => undefined);
    const deps: LocalDatabaseDependencies = {
      platform: "linux",
      arch: "x64",
      binaries: bins,
      runCommand,
      probe: async () => true,
      findPort: async () => 1,
    };

    const result = await ensureLocalDatabase({ dataDir, deps });

    expect(result).toEqual({
      dataDir,
      databaseUrl: runtime(55433).databaseUrl,
      port: 55433,
      started: false,
    });
    expect(runCommand).not.toHaveBeenCalled();
  });

  it("creates a runtime config when the existing file is corrupt", async () => {
    const dataDir = await tempDir();
    await writeFile(join(dataDir, "runtime.json"), "not-json");
    const deps: LocalDatabaseDependencies = {
      binaries: bins,
      findPort: async () => 56124,
      probe: async () => true,
      runCommand: async () => undefined,
    };
    const result = await ensureLocalDatabase({ dataDir, deps });
    expect(result).toMatchObject({ port: 56124, started: false });
    const saved = JSON.parse(
      await readFile(join(dataDir, "runtime.json"), "utf8"),
    ) as LocalDatabaseRuntime;
    expect(saved.port).toBe(56124);
    expect(saved.password.length).toBeGreaterThan(20);
  });

  it("waits for a fresh startup lock, retries on a stale lock, and handles disappearing lock targets", async () => {
    const freshDir = await tempDir();
    await writeRuntime(freshDir);
    const freshLock = join(freshDir, "database.lock");
    await writeFile(freshLock, "other\n");
    let probeCount = 0;
    const sleep = vi.fn(async () => {
      await rm(freshLock, { force: true });
    });
    const result = await ensureLocalDatabase({
      dataDir: freshDir,
      deps: {
        binaries: bins,
        runCommand: async () => undefined,
        probe: async () => {
          probeCount += 1;
          return probeCount >= 2;
        },
        findPort: async () => 56125,
        sleep,
        now: () => 1_000,
      },
    });
    expect(result.started).toBe(false);
    expect(sleep).toHaveBeenCalledWith(200);

    const staleDir = await tempDir();
    await writeRuntime(staleDir);
    await markCluster(staleDir);
    const staleLock = join(staleDir, "database.lock");
    await writeFile(staleLock, "old\n");
    const old = new Date("2020-01-01T00:00:00.000Z");
    await utimes(staleLock, old, old);
    let staleProbe = 0;
    const staleResult = await ensureLocalDatabase({
      dataDir: staleDir,
      deps: {
        binaries: bins,
        runCommand: async () => undefined,
        probe: async () => {
          staleProbe += 1;
          return staleProbe >= 2;
        },
        findPort: async () => 56126,
        now: () => Date.now(),
        lockStaleMs: 1_000,
      },
    });
    expect(staleResult.started).toBe(false);
    expect(existsSync(staleLock)).toBe(false);

    const danglingDir = await tempDir();
    await writeRuntime(danglingDir);
    await symlink("/missing-lock-target", join(danglingDir, "database.lock"));
    let danglingProbe = 0;
    const danglingResult = await ensureLocalDatabase({
      dataDir: danglingDir,
      deps: {
        binaries: bins,
        runCommand: async () => undefined,
        probe: async () => {
          danglingProbe += 1;
          return danglingProbe >= 2;
        },
        findPort: async () => 56127,
        now: () => 1_000,
      },
    });
    expect(danglingResult.started).toBe(false);
  });

  it("reports lock timeout and non-EEXIST/stat failures", async () => {
    const timeoutDir = await tempDir();
    await writeRuntime(timeoutDir);
    await writeFile(join(timeoutDir, "database.lock"), "busy\n");
    await expect(
      ensureLocalDatabase({
        dataDir: timeoutDir,
        deps: {
          binaries: bins,
          runCommand: async () => undefined,
          probe: async () => false,
          findPort: async () => 56128,
          now: () => Date.now(),
          lockTimeoutMs: 0,
        },
      }),
    ).rejects.toThrow(/Timed out waiting/);

    const loopDir = await tempDir();
    await writeRuntime(loopDir);
    const loopPath = join(loopDir, "database.lock");
    await symlink(loopPath, loopPath);
    await expect(
      ensureLocalDatabase({
        dataDir: loopDir,
        deps: {
          binaries: bins,
          runCommand: async () => undefined,
          probe: async () => false,
          findPort: async () => 56129,
        },
      }),
    ).rejects.toMatchObject({ code: "ELOOP" });

    if (process.platform !== "win32" && process.getuid?.() !== 0) {
      const deniedDir = await tempDir();
      await writeRuntime(deniedDir);
      await chmod(deniedDir, 0o500);
      try {
        await expect(
          ensureLocalDatabase({
            dataDir: deniedDir,
            deps: {
              binaries: bins,
              runCommand: async () => undefined,
              probe: async () => false,
              findPort: async () => 56130,
            },
          }),
        ).rejects.toMatchObject({ code: "EACCES" });
      } finally {
        await chmod(deniedDir, 0o700);
      }
    }
  });

  it("rotates the port when pg_ctl fails once, preserves the password, and reports failures", async () => {
    const retryDir = await tempDir();
    await writeRuntime(retryDir, runtime(51001, "keep-password"));
    await markCluster(retryDir);
    let starts = 0;
    const calls: string[][] = [];
    const result = await ensureLocalDatabase({
      dataDir: retryDir,
      deps: {
        binaries: bins,
        runCommand: async (command, args) => {
          calls.push([command, ...args]);
          if (command === bins.pg_ctl) {
            starts += 1;
            if (starts === 1) throw new Error("port already in use");
          }
        },
        probe: async () => starts >= 2,
        findPort: async () => 51002,
      },
    });
    expect(result).toMatchObject({ port: 51002, started: true });
    expect(result.databaseUrl).toContain("keep-password");
    expect(calls.some((call) => call.join(" ").includes("51001"))).toBe(true);
    const saved = JSON.parse(
      await readFile(join(retryDir, "runtime.json"), "utf8"),
    ) as LocalDatabaseRuntime;
    expect(saved.port).toBe(51002);
    expect(saved.password).toBe("keep-password");

    const failTwiceDir = await tempDir();
    await writeRuntime(failTwiceDir);
    await markCluster(failTwiceDir);
    await expect(
      ensureLocalDatabase({
        dataDir: failTwiceDir,
        deps: {
          binaries: bins,
          runCommand: () => Promise.reject(new Error("string failure")),
          probe: async () => false,
          findPort: async () => 51003,
        },
      }),
    ).rejects.toThrow(/PostgreSQL command failed.*string failure/);

    const neverReadyDir = await tempDir();
    await writeRuntime(neverReadyDir);
    await markCluster(neverReadyDir);
    await expect(
      ensureLocalDatabase({
        dataDir: neverReadyDir,
        deps: {
          binaries: bins,
          runCommand: async () => undefined,
          probe: async () => false,
          findPort: async () => 51004,
          sleep: async () => undefined,
        },
      }),
    ).rejects.toThrow(/did not become ready/);
  });
});

describe("database status and shutdown", () => {
  it("reports uninitialized, running and stopped states", async () => {
    const dataDir = await tempDir();
    expect(await localDatabaseStatus(dataDir, { binaries: bins })).toEqual({
      dataDir,
      state: "uninitialized",
    });
    await writeRuntime(dataDir, runtime(55434));
    expect(await localDatabaseStatus(dataDir, { binaries: bins })).toEqual({
      dataDir,
      state: "uninitialized",
    });
    await markCluster(dataDir);
    const running = await localDatabaseStatus(dataDir, {
      binaries: bins,
      probe: async () => true,
    });
    expect(running).toEqual({
      dataDir,
      state: "running",
      port: 55434,
      databaseUrl: runtime(55434).databaseUrl,
    });
    const stopped = await localDatabaseStatus(dataDir, {
      binaries: bins,
      probe: async () => false,
    });
    expect(stopped).toEqual({ dataDir, state: "stopped", port: 55434 });
  });

  it("stops only a configured running database and reports no-op cases", async () => {
    const dataDir = await tempDir();
    const runCommand = vi.fn(async () => undefined);
    expect(
      await stopLocalDatabase(dataDir, { binaries: bins, runCommand, probe: async () => true }),
    ).toBe(false);
    await writeRuntime(dataDir);
    expect(
      await stopLocalDatabase(dataDir, { binaries: bins, runCommand, probe: async () => true }),
    ).toBe(false);
    await markCluster(dataDir);
    expect(
      await stopLocalDatabase(dataDir, { binaries: bins, runCommand, probe: async () => false }),
    ).toBe(false);
    expect(runCommand).not.toHaveBeenCalled();
    expect(
      await stopLocalDatabase(dataDir, { binaries: bins, runCommand, probe: async () => true }),
    ).toBe(true);
    expect(runCommand).toHaveBeenCalledWith(
      bins.pg_ctl,
      ["-D", join(dataDir, "postgres"), "-m", "fast", "-w", "stop"],
      expect.objectContaining({ env: { LC_MESSAGES: "C" } }),
    );
  });
});

describe("packaged runtime preparation", () => {
  it("requires a migrations folder before starting the database", async () => {
    const localDatabase = vi.fn(async () => {
      throw new Error("should not run");
    });
    await expect(
      preparePackagedRuntime({
        env: { LOG_LEVEL: "silent" },
        localDatabase,
      }),
    ).rejects.toThrow(/ROLEPLAY_MIGRATIONS_DIR/);
    expect(localDatabase).not.toHaveBeenCalled();
  });

  it("prepares media/import paths, starts the database and applies migrations", async () => {
    const root = await tempDir();
    const dataDir = join(root, "runtime");
    const env: NodeJS.ProcessEnv = { LOG_LEVEL: "silent" };
    const localDatabase = vi.fn(async (options: { dataDir: string }) => ({
      dataDir: options.dataDir,
      databaseUrl: "postgresql://roleplay:secret@127.0.0.1:55435/postgres",
      port: 55435,
      started: true,
    }));
    const migrate = vi.fn(async () => undefined);
    const result = await preparePackagedRuntime({
      env,
      dataDir,
      migrationsFolder: "/migrations",
      localDatabase,
      migrate,
    });
    expect(result).toMatchObject({
      dataDir,
      postgresDir: join(dataDir, "postgres"),
      databaseUrl: "postgresql://roleplay:secret@127.0.0.1:55435/postgres",
      mediaDir: join(dataDir, "media"),
      importDir: join(dataDir, "imports"),
      started: true,
    });
    expect(existsSync(join(dataDir, "media"))).toBe(true);
    expect(existsSync(join(dataDir, "imports"))).toBe(true);
    expect(env.DATABASE_URL).toBe(result.databaseUrl);
    expect(env.ROLEPLAY_MEDIA_DIR).toBe(result.mediaDir);
    expect(env.ROLEPLAY_IMPORT_DIR).toBe(result.importDir);
    expect(migrate).toHaveBeenCalledWith(
      expect.objectContaining({ databaseUrl: result.databaseUrl, migrationsFolder: "/migrations" }),
    );
  });

  it("starts a real embedded PostgreSQL cluster, migrates, and stops it cleanly", async () => {
    const dataDir = await tempDir("roleplay-packaged-runtime-");
    const migrationsFolder = fileURLToPath(new URL("../drizzle", import.meta.url));
    const previous = {
      ROLEPLAY_DATA_DIR: process.env.ROLEPLAY_DATA_DIR,
      ROLEPLAY_MIGRATIONS_DIR: process.env.ROLEPLAY_MIGRATIONS_DIR,
      DATABASE_URL: process.env.DATABASE_URL,
      LOG_LEVEL: process.env.LOG_LEVEL,
    };
    process.env.ROLEPLAY_DATA_DIR = dataDir;
    process.env.ROLEPLAY_MIGRATIONS_DIR = migrationsFolder;
    delete process.env.LOG_LEVEL;
    try {
      const runtimeResult = await preparePackagedRuntime();
      expect(runtimeResult.dataDir).toBe(resolve(dataDir));
      expect(runtimeResult.started).toBe(true);
      expect(await probeDatabase(runtimeResult.databaseUrl)).toBe(true);
      expect(await localDatabaseStatus(dataDir)).toMatchObject({
        state: "running",
        databaseUrl: runtimeResult.databaseUrl,
      });
      expect(await stopLocalDatabase(dataDir)).toBe(true);
      expect(await localDatabaseStatus(dataDir)).toMatchObject({ state: "stopped" });
      expect(await stopLocalDatabase(dataDir)).toBe(false);
    } finally {
      await stopLocalDatabase(dataDir).catch(() => false);
      await rm(dataDir, { recursive: true, force: true });
      for (const [key, value] of Object.entries(previous)) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
    }
  }, 120_000);
});
