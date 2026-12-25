import { spawn, type ChildProcess } from "node:child_process";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { createCampaign, createCharacter } from "@roleplay/core";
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

  it("starts the desktop API sidecar without static UI and allows Tauri origins", async () => {
    const port = await freePort();
    const child = spawn(tsxBin, ["packages/web/src/index.ts"], {
      cwd: repoRoot,
      env: baseEnv({
        ROLEPLAY_DESKTOP: "1",
        ROLEPLAY_WEB_HOST: "127.0.0.1",
        ROLEPLAY_WEB_PORT: String(port),
      }),
      stdio: ["ignore", "pipe", "pipe"],
    });
    try {
      await waitForHealth(`http://127.0.0.1:${port}/api/health`);
      const health = await fetch(`http://127.0.0.1:${port}/api/health`, {
        headers: { origin: "tauri://localhost" },
      });
      expect(health.status).toBe(200);
      expect(health.headers.get("access-control-allow-origin")).toBe("tauri://localhost");
      const root = await fetch(`http://127.0.0.1:${port}/`);
      expect(root.status).toBe(404);
      const exited = waitForExit(child);
      child.kill("SIGTERM");
      expect(await exited).toBe(0);
    } finally {
      if (child.exitCode === null) child.kill("SIGKILL");
    }
  });

  it("keeps uploaded media available after a hard process kill and restart", async () => {
    await suite.reset();
    const campaign = await createCampaign(suite.handle.db, { name: "Crash Crown" });
    const pc = await createCharacter(suite.handle.db, {
      campaign: campaign.id,
      name: "Kael",
      role: "pc",
    });
    const mediaDir = join(workDir, "crash-media");
    await mkdir(mediaDir, { recursive: true });
    const port = await freePort();
    const startServer = () =>
      spawn(tsxBin, ["packages/web/src/index.ts"], {
        cwd: repoRoot,
        env: baseEnv({
          ROLEPLAY_WEB_HOST: "127.0.0.1",
          ROLEPLAY_WEB_PORT: String(port),
          ROLEPLAY_MEDIA_DIR: mediaDir,
          ROLEPLAY_IMPORT_DIR: mediaDir,
        }),
        stdio: ["ignore", "pipe", "pipe"],
      });
    const first = startServer();
    let second: ChildProcess | undefined;
    try {
      await waitForHealth(`http://127.0.0.1:${port}/api/health`);
      const form = new FormData();
      form.set("campaign", campaign.slug);
      form.set("entityType", "character");
      form.set("entity", pc.id);
      form.set(
        "file",
        new File(
          [
            Buffer.from(
              "iVBORw0KGgoAAAANSUhEUgAAAAoAAAAKCAYAAACNMs+9AAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAFklEQVQYlWMQkdP4TwxmGFUoQtfgAQBnLYbFEKfWTwAAAABJRU5ErkJggg==",
              "base64",
            ),
          ],
          "portrait.png",
          { type: "image/png" },
        ),
      );
      const upload = await fetch(`http://127.0.0.1:${port}/api/images`, {
        method: "POST",
        body: form,
      });
      expect(upload.status).toBe(201);
      const uploaded = (await upload.json()) as { image: { id: string } };
      const mediaUrl = `http://127.0.0.1:${port}/media/${uploaded.image.id}/card`;
      expect((await fetch(mediaUrl)).status).toBe(200);

      const killed = waitForExit(first);
      first.kill("SIGKILL");
      await killed;

      second = startServer();
      await waitForHealth(`http://127.0.0.1:${port}/api/health`);
      const servedAfterRestart = await fetch(mediaUrl);
      expect(servedAfterRestart.status).toBe(200);
      expect(servedAfterRestart.headers.get("content-type")).toBe("image/webp");
      const detail = await fetch(
        `http://127.0.0.1:${port}/api/campaigns/${campaign.slug}/characters/${pc.id}`,
      );
      expect(detail.status).toBe(200);
      const body = (await detail.json()) as { character: { imageUrl: string | null } };
      expect(body.character.imageUrl).toContain(`/media/${uploaded.image.id}/`);

      const stopped = waitForExit(second);
      second.kill("SIGTERM");
      // The tsx wrapper can report the forwarded signal instead of the inner graceful exit code.
      expect([0, null, 143]).toContain(await stopped);
    } finally {
      if (first.exitCode === null) first.kill("SIGKILL");
      if (second && second.exitCode === null) second.kill("SIGKILL");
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
