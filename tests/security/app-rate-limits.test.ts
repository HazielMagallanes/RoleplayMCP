import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { LocalMediaStore, createLogger } from "@roleplay/core";
import { createWebApp } from "@roleplay/web/app";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { openSuiteDatabase, type SuiteDatabase } from "../support/database.js";
import { createSuiteApp } from "../support/web-app.js";

let suite: SuiteDatabase;

beforeAll(async () => {
  suite = await openSuiteDatabase();
});

afterAll(async () => {
  await suite.close();
});

describe("HTTP route rate-limit buckets", () => {
  it("returns 429 when session, image, MCP, API and media buckets overflow", async () => {
    const web = await createSuiteApp(suite.handle.db);
    try {
      let last = 0;
      for (let index = 0; index < 11; index += 1) {
        const response = await web.app.request("/api/session", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: "{}",
        });
        last = response.status;
      }
      expect(last).toBe(429);

      last = 0;
      for (let index = 0; index < 13; index += 1) {
        const response = await web.app.request("/api/images", { method: "POST" });
        last = response.status;
      }
      expect(last).toBe(429);

      last = 0;
      for (let index = 0; index < 121; index += 1) {
        const response = await web.app.request("/mcp");
        last = response.status;
      }
      expect(last).toBe(429);

      last = 0;
      for (let index = 0; index < 301; index += 1) {
        const response = await web.app.request("/api/not-a-route");
        last = response.status;
      }
      expect(last).toBe(429);

      last = 0;
      for (let index = 0; index < 601; index += 1) {
        const response = await web.app.request("/media/not-valid/card");
        last = response.status;
      }
      expect(last).toBe(429);
    } finally {
      await web.close();
    }
  }, 60_000);

  it("serves the API text fallback and SPA navigation fallback", async () => {
    const mediaDir = await mkdtemp(join(tmpdir(), "roleplay-static-"));
    const uiDir = join(mediaDir, "ui");
    await mkdir(uiDir, { recursive: true });
    await writeFile(join(uiDir, "index.html"), "<html>spa</html>");
    const baseConfig = {
      databaseUrl: "postgres://unused",
      mediaDir,
      importDir: mediaDir,
      webHost: "127.0.0.1",
      webPort: 4317,
      logLevel: "silent",
    };
    try {
      const noUi = createWebApp({
        db: suite.handle.db,
        config: baseConfig,
        mediaStore: new LocalMediaStore(mediaDir),
        logger: createLogger("silent", 1),
        uiDir: join(mediaDir, "missing-ui"),
      }).app;
      const root = await noUi.request("/");
      expect(root.status).toBe(200);
      expect(await root.text()).toContain("RoleplayMCP API is running.");
      expect((await noUi.request("/api")).status).toBe(404);

      const withUi = createWebApp({
        db: suite.handle.db,
        config: baseConfig,
        mediaStore: new LocalMediaStore(mediaDir),
        logger: createLogger("silent", 1),
        uiDir,
      }).app;
      const navigation = await withUi.request("/c/demo/characters");
      expect(navigation.status).toBe(200);
      expect(navigation.headers.get("cache-control")).toBe("no-cache");
      expect(await navigation.text()).toContain("spa");
      expect((await withUi.request("/api/not-a-route")).status).toBe(404);
    } finally {
      await rm(mediaDir, { recursive: true, force: true });
    }
  });
});
