import { mkdtemp, mkdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, dirname, resolve } from "node:path";
import { performance } from "node:perf_hooks";
import { fileURLToPath } from "node:url";
import { PostgreSqlContainer } from "@testcontainers/postgresql";
import { LocalMediaStore, createDatabase, createLogger } from "../../packages/core/src/index.js";
import { runMigrations } from "../../packages/core/src/db/migrate.js";
import { seedDemo } from "../../packages/core/src/seed/demo.js";
import { createWebApp } from "../../packages/web/src/app.js";
import { checkLoadCeilings, loadCeilingsFromEnv } from "./load-budget.js";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const requests = Number(process.env.LOAD_REQUESTS ?? "60");
const concurrency = Number(process.env.LOAD_CONCURRENCY ?? "8");
const postgresImage =
  "postgres:18-alpine@sha256:0115267ab5a509022df9319c77be365cef335adb71556c75f60f5360ee247e71";
const ceilings = loadCeilingsFromEnv();

interface LoadResult {
  scenario: string;
  requests: number;
  errors: number;
  requestsPerSecond: number;
  p50Ms: number;
  p95Ms: number;
  p99Ms: number;
}

function percentile(sorted: number[], fraction: number): number {
  const index = Math.min(sorted.length - 1, Math.floor(sorted.length * fraction));
  return sorted[index] ?? 0;
}

async function runScenario(
  name: string,
  path: string,
  runRequest: (path: string) => Promise<Response>,
): Promise<LoadResult> {
  for (let warmup = 0; warmup < 5; warmup += 1) {
    const response = await runRequest(path);
    await response.arrayBuffer();
  }
  const latencies: number[] = [];
  let errors = 0;
  let next = 0;
  const started = performance.now();
  const worker = async () => {
    while (true) {
      const index = next;
      next += 1;
      if (index >= requests) return;
      const requestStarted = performance.now();
      try {
        const response = await runRequest(path);
        await response.arrayBuffer();
        if (!response.ok) errors += 1;
      } catch {
        errors += 1;
      }
      latencies.push(performance.now() - requestStarted);
    }
  };
  await Promise.all(Array.from({ length: concurrency }, () => worker()));
  const elapsedSeconds = (performance.now() - started) / 1_000;
  latencies.sort((left, right) => left - right);
  return {
    scenario: name,
    requests,
    errors,
    requestsPerSecond: Number((requests / elapsedSeconds).toFixed(1)),
    p50Ms: Number(percentile(latencies, 0.5).toFixed(2)),
    p95Ms: Number(percentile(latencies, 0.95).toFixed(2)),
    p99Ms: Number(percentile(latencies, 0.99).toFixed(2)),
  };
}

const container = await new PostgreSqlContainer(postgresImage)
  .withDatabase("roleplay_load")
  .withUsername("roleplay")
  .withPassword("roleplay")
  .start();
let workDir: string | undefined;
let database: ReturnType<typeof createDatabase> | undefined;
try {
  workDir = await mkdtemp(join(tmpdir(), "roleplay-load-"));
  await mkdir(join(workDir, "media"), { recursive: true });
  await mkdir(join(workDir, "imports"), { recursive: true });
  const connectionString = container.getConnectionUri();
  const logger = createLogger("silent", 1);
  await runMigrations({
    databaseUrl: connectionString,
    migrationsFolder: join(repoRoot, "packages", "core", "drizzle"),
    logger,
  });
  const slug = await seedDemo(connectionString);
  if (!slug) throw new Error("load fixture campaign was not created");
  database = createDatabase(connectionString, { max: 20 });
  const { app } = createWebApp({
    db: database.db,
    config: {
      databaseUrl: connectionString,
      mediaDir: join(workDir, "media"),
      importDir: join(workDir, "imports"),
      webHost: "127.0.0.1",
      webPort: 4317,
      logLevel: "silent",
    },
    mediaStore: new LocalMediaStore(join(workDir, "media")),
    logger,
  });
  const runRequest = (path: string) =>
    Promise.resolve(app.request(path, { headers: { host: "127.0.0.1:4317" } }));
  const scenarios = await Promise.all([
    runScenario("overview", `/api/campaigns/${slug}`, runRequest),
    runScenario("character detail", `/api/campaigns/${slug}/characters/Kael`, runRequest),
    runScenario("characters list", `/api/campaigns/${slug}/characters?limit=50`, runRequest),
    runScenario("timeline", `/api/campaigns/${slug}/events?limit=50`, runRequest),
  ]);
  const violations = checkLoadCeilings(scenarios, ceilings);
  const results = {
    generatedAt: new Date().toISOString(),
    requests,
    concurrency,
    ceilings,
    withinCeilings: violations.length === 0,
    violations,
    scenarios,
  };
  console.log(JSON.stringify(results, null, 2));
  await mkdir(join(repoRoot, "performance-results"), { recursive: true });
  const { writeFile } = await import("node:fs/promises");
  await writeFile(
    join(repoRoot, "performance-results", "http.json"),
    `${JSON.stringify(results, null, 2)}\n`,
  );
  if (violations.length > 0) {
    console.error(`Load latency ceilings exceeded:\n- ${violations.join("\n- ")}`);
    process.exitCode = 1;
  }
} finally {
  await database?.close();
  await container.stop();
  if (workDir) await rm(workDir, { recursive: true, force: true });
}
