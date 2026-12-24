import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { PostgreSqlContainer } from "@testcontainers/postgresql";
import { createLogger } from "@roleplay/core";
import { runMigrations } from "@roleplay/core/migrations";
import { seedDemo } from "@roleplay/core/seed";
import { E2E_API_TOKEN, E2E_PORT, E2E_STORAGE_STATE } from "./constants.js";

const repoRoot = fileURLToPath(new URL("../..", import.meta.url));
const postgresImage =
  "postgres:18-alpine@sha256:0115267ab5a509022df9319c77be365cef335adb71556c75f60f5360ee247e71";
const storageStatePath = join(repoRoot, "packages", "ui", E2E_STORAGE_STATE);
const baseUrl = `http://127.0.0.1:${E2E_PORT}`;

function waitForExit(child: ChildProcess, timeoutMs = 10_000): Promise<void> {
  if (child.exitCode !== null) return Promise.resolve();
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      resolve();
    }, timeoutMs);
    child.once("exit", () => {
      clearTimeout(timer);
      resolve();
    });
  });
}

async function waitForHealth(getLogs: () => string): Promise<void> {
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`${baseUrl}/api/health`);
      if (response.ok) return;
    } catch {
      // Server process is still starting.
    }
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  throw new Error(`E2E web server did not become healthy:\n${getLogs()}`);
}

export default async function globalSetup(): Promise<() => Promise<void>> {
  const build = spawnSync("pnpm", ["build"], { cwd: repoRoot, stdio: "inherit" });
  if (build.status !== 0) throw new Error("Could not build the application for E2E tests.");

  const container = await new PostgreSqlContainer(postgresImage)
    .withDatabase("roleplay_e2e")
    .withUsername("roleplay")
    .withPassword("roleplay")
    .start();

  let server: ChildProcess | undefined;
  let workDir: string | undefined;
  let logs = "";

  try {
    const connectionString = container.getConnectionUri();
    const logger = createLogger("silent", 1);
    await runMigrations({
      databaseUrl: connectionString,
      migrationsFolder: join(repoRoot, "packages", "core", "drizzle"),
      logger,
    });
    const slug = await seedDemo(connectionString);
    if (!slug) throw new Error("E2E fixture campaign was not created.");

    workDir = await mkdtemp(join(tmpdir(), "roleplay-e2e-"));
    server = spawn(process.execPath, ["packages/web/dist/index.js"], {
      cwd: repoRoot,
      env: {
        ...process.env,
        DATABASE_URL: connectionString,
        ROLEPLAY_MEDIA_DIR: join(workDir, "media"),
        ROLEPLAY_IMPORT_DIR: join(workDir, "imports"),
        ROLEPLAY_WEB_HOST: "127.0.0.1",
        ROLEPLAY_WEB_PORT: String(E2E_PORT),
        ROLEPLAY_API_TOKEN: E2E_API_TOKEN,
        LOG_LEVEL: "warn",
      },
      stdio: ["ignore", "pipe", "pipe"],
    });
    server.stdout?.on("data", (chunk: Buffer) => {
      logs += chunk.toString();
    });
    server.stderr?.on("data", (chunk: Buffer) => {
      logs += chunk.toString();
    });

    await waitForHealth(() => logs);
    await mkdir(join(repoRoot, "packages", "ui", "test-results", ".auth"), {
      recursive: true,
    });
    await writeFile(
      storageStatePath,
      JSON.stringify({
        cookies: [
          {
            name: "roleplay_session",
            value: E2E_API_TOKEN,
            domain: "127.0.0.1",
            path: "/",
            expires: -1,
            httpOnly: true,
            secure: false,
            sameSite: "Strict",
          },
        ],
        origins: [],
      }),
    );
  } catch (error) {
    server?.kill("SIGKILL");
    if (workDir) await rm(workDir, { recursive: true, force: true });
    await container.stop();
    throw error;
  }

  return async () => {
    if (server) {
      server.kill("SIGTERM");
      await waitForExit(server);
    }
    await container.stop();
    if (workDir) await rm(workDir, { recursive: true, force: true });
    await rm(join(repoRoot, "packages", "ui", "test-results", ".auth"), {
      recursive: true,
      force: true,
    });
  };
}
