import { spawn, type ChildProcess } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { openSuiteDatabase, type SuiteDatabase } from "../support/database.js";

const repoRoot = fileURLToPath(new URL("../..", import.meta.url));
const tsxBin = join(repoRoot, "node_modules", ".bin", "tsx");

let suite: SuiteDatabase;
let workDir: string;

beforeAll(async () => {
  suite = await openSuiteDatabase();
  workDir = await mkdtemp(join(tmpdir(), "roleplay-runtime-"));
});

afterAll(async () => {
  await suite.close();
  await rm(workDir, { recursive: true, force: true });
});

function baseEnv(extra: Record<string, string> = {}): NodeJS.ProcessEnv {
  return {
    ...process.env,
    DATABASE_URL: suite.connectionString,
    ROLEPLAY_MEDIA_DIR: join(workDir, "media"),
    ROLEPLAY_IMPORT_DIR: join(workDir, "imports"),
    LOG_LEVEL: "silent",
    ...extra,
  };
}

async function freePort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  const port = typeof address === "object" && address ? address.port : 0;
  await new Promise<void>((resolve) => server.close(() => resolve()));
  return port;
}

function waitForExit(child: ChildProcess, timeoutMs = 10_000): Promise<number | null> {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      child.kill("SIGKILL");
      reject(new Error("process did not exit in time"));
    }, timeoutMs);
    child.once("exit", (code) => {
      clearTimeout(timeout);
      resolve(code);
    });
  });
}

async function waitForHealth(url: string, timeoutMs = 20_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(url);
      if (response.ok) return;
    } catch {
      // The process is still starting.
    }
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  throw new Error(`timed out waiting for ${url}`);
}

describe("runtime process entrypoints", () => {
  it("serves health and shuts down gracefully on SIGTERM", async () => {
    const port = await freePort();
    const child = spawn(tsxBin, ["packages/web/src/index.ts"], {
      cwd: repoRoot,
      env: baseEnv({
        ROLEPLAY_WEB_HOST: "127.0.0.1",
        ROLEPLAY_WEB_PORT: String(port),
      }),
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stderr = "";
    child.stderr?.on("data", (chunk: Buffer) => {
      stderr += chunk.toString();
    });
    try {
      await waitForHealth(`http://127.0.0.1:${port}/api/health`);
      const health = await fetch(`http://127.0.0.1:${port}/api/health`);
      expect(health.status).toBe(200);
      expect(await health.json()).toEqual({ ok: true, database: "ok" });

      const exited = waitForExit(child);
      child.kill("SIGTERM");
      expect(await exited, stderr).toBe(0);
    } finally {
      if (child.exitCode === null) child.kill("SIGKILL");
    }
  });

  it("serves MCP over stdio and lists the registered tools", async () => {
    const env = Object.fromEntries(
      Object.entries(baseEnv()).filter(
        (entry): entry is [string, string] => entry[1] !== undefined,
      ),
    );
    const transport = new StdioClientTransport({
      command: tsxBin,
      args: ["packages/mcp/src/index.ts"],
      cwd: repoRoot,
      env,
      stderr: "pipe",
    });
    const client = new Client({ name: "process-test", version: "0.0.1" });
    try {
      await client.connect(transport);
      const { tools } = await client.listTools();
      expect(tools).toHaveLength(41);
      const { prompts } = await client.listPrompts();
      expect(prompts).toHaveLength(4);
    } finally {
      await client.close();
    }
  });
});
