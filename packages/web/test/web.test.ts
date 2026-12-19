import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { randomFillSync } from "node:crypto";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import {
  LocalMediaStore,
  createCampaign,
  createCharacter,
  createFaction,
  createLogger,
  type AppConfig,
} from "@roleplay/core";
import { createWebApp } from "../src/app.js";
import { startTestDatabase, type TestDatabase } from "../../core/test/test-db.js";

let testDb: TestDatabase;
let mediaDir: string;
let app: Awaited<ReturnType<typeof createWebApp>>["app"];

beforeAll(async () => {
  testDb = await startTestDatabase();
  mediaDir = await mkdtemp(join(tmpdir(), "roleplay-web-test-"));
  const config: AppConfig = {
    databaseUrl: testDb.connectionString,
    mediaDir,
    importDir: mediaDir,
    webHost: "127.0.0.1",
    webPort: 4317,
    logLevel: "silent",
  };
  const created = createWebApp({
    db: testDb.handle.db,
    config,
    mediaStore: new LocalMediaStore(mediaDir),
    logger: createLogger("silent", 1),
  });
  app = created.app;
}, 120_000);

afterAll(async () => {
  await testDb.stop();
  await rm(mediaDir, { recursive: true, force: true });
}, 60_000);

beforeEach(async () => {
  await testDb.reset();
}, 30_000);

async function fixture() {
  const campaign = await createCampaign(testDb.handle.db, {
    name: "Web Crown",
    genre: "Dark fantasy",
    premise: "A web test.",
    worldDateLabel: "Long Night",
  });
  const pc = await createCharacter(testDb.handle.db, {
    campaign: campaign.id,
    name: "Kael",
    role: "pc",
    summary: "A test PC",
  });
  return { campaign, pc };
}

function testConfig(overrides: Partial<AppConfig> = {}): AppConfig {
  return {
    databaseUrl: testDb.connectionString,
    mediaDir,
    importDir: mediaDir,
    webHost: "127.0.0.1",
    webPort: 4317,
    logLevel: "silent",
    ...overrides,
  };
}

describe("web API", () => {
  it("serves health, campaigns and character summaries", async () => {
    const { campaign } = await fixture();

    const health = await app.request("/api/health");
    expect(health.status).toBe(200);
    expect(await health.json()).toEqual({ ok: true, database: "ok" });

    const campaignsResponse = await app.request("/api/campaigns");
    expect(campaignsResponse.status).toBe(200);
    const campaigns = (await campaignsResponse.json()) as { campaigns: { slug: string }[] };
    expect(campaigns.campaigns[0]?.slug).toBe(campaign.slug);

    const overviewResponse = await app.request(`/api/campaigns/${campaign.slug}`);
    expect(overviewResponse.status).toBe(200);
    const overview = (await overviewResponse.json()) as {
      campaign: { theme: { preset: string } };
      playerCharacters: { name: string; placeholder: string; stats?: unknown }[];
    };
    expect(overview.campaign.theme.preset).toBe("slate");
    expect(overview.playerCharacters[0]?.name).toBe("Kael");
    expect(overview.playerCharacters[0]?.placeholder).toBe("pc_question");
    expect(overview.playerCharacters[0]?.stats).toBeUndefined();

    const charactersResponse = await app.request(
      `/api/campaigns/${campaign.slug}/characters?role=pc`,
    );
    expect(charactersResponse.status).toBe(200);
    const characters = (await charactersResponse.json()) as { items: { name: string }[] };
    expect(characters.items).toHaveLength(1);
    expect(characters.items[0]?.name).toBe("Kael");
  });

  it("returns the standard error envelope for validation failures", async () => {
    const { campaign } = await fixture();
    const response = await app.request(`/api/campaigns/${campaign.slug}/characters?limit=999`);
    expect(response.status).toBe(400);
    const body = (await response.json()) as { error?: { code?: string; message?: string } };
    expect(body.error?.code).toBe("BAD_REQUEST");
    expect(body.error?.message).toContain("limit");
    expect(body.error?.message).not.toContain("ZodError");
  });

  it("paginates factions with a keyset cursor", async () => {
    const { campaign } = await fixture();
    await createFaction(testDb.handle.db, { campaign: campaign.id, name: "Alpha" });
    await createFaction(testDb.handle.db, { campaign: campaign.id, name: "Beta" });

    const first = await app.request(`/api/campaigns/${campaign.slug}/factions?limit=1`);
    expect(first.status).toBe(200);
    const firstPage = (await first.json()) as {
      items: { name: string }[];
      nextCursor: string | null;
    };
    expect(firstPage.items.map((item) => item.name)).toEqual(["Alpha"]);
    expect(firstPage.nextCursor).toBeTruthy();

    const second = await app.request(
      `/api/campaigns/${campaign.slug}/factions?limit=1&cursor=${encodeURIComponent(firstPage.nextCursor!)}`,
    );
    const secondPage = (await second.json()) as { items: { name: string }[] };
    expect(secondPage.items.map((item) => item.name)).toEqual(["Beta"]);
  });

  it("returns a JSON 413 for oversized request bodies", async () => {
    const response = await app.request("/api/campaigns", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ padding: "a".repeat(3 * 1024 * 1024) }),
    });
    expect(response.status).toBe(413);
    const body = (await response.json()) as { error?: { code?: string } };
    expect(body.error?.code).toBe("PAYLOAD_TOO_LARGE");
  });

  it("returns the standard envelope for unsupported media types", async () => {
    const { campaign } = await fixture();
    const response = await app.request(`/api/campaigns/${campaign.slug}/theme`, {
      method: "PATCH",
      headers: { "content-type": "text/plain" },
      body: "{}",
    });
    expect(response.status).toBe(415);
    const body = (await response.json()) as { error?: { code?: string } };
    expect(body.error?.code).toBe("UNSUPPORTED_MEDIA_TYPE");
  });

  it("rejects oversized pagination cursors", async () => {
    const { campaign } = await fixture();
    const response = await app.request(
      `/api/campaigns/${campaign.slug}/characters?cursor=${"x".repeat(600)}`,
    );
    expect(response.status).toBe(400);
    const body = (await response.json()) as { error?: { code?: string } };
    expect(body.error?.code).toBe("BAD_REQUEST");
  });

  it("returns 400 for service validation errors", async () => {
    const response = await app.request("/api/campaigns/%20/images/character/Kael", {
      method: "DELETE",
    });
    expect(response.status).toBe(400);
    const body = (await response.json()) as {
      error?: { code?: string; requestId?: string };
    };
    expect(body.error?.code).toBe("BAD_REQUEST");
    expect(body.error?.requestId).toBeTruthy();
  });

  it("rejects search filters that are too long", async () => {
    const { campaign } = await fixture();
    const response = await app.request(
      `/api/campaigns/${campaign.slug}/characters?q=${"x".repeat(201)}`,
    );
    expect(response.status).toBe(400);
  });

  it("marks API responses no-store and documents auth responses", async () => {
    const list = await app.request("/api/campaigns");
    expect(list.headers.get("cache-control")).toBe("no-store");

    const specResponse = await app.request("/api/openapi.json");
    const spec = (await specResponse.json()) as {
      paths: Record<string, Record<string, { responses?: Record<string, unknown> }>>;
    };
    const responses = spec.paths["/api/campaigns"]?.get?.responses ?? {};
    expect(responses["401"]).toBeDefined();
    expect(responses["403"]).toBeDefined();
    expect(responses["429"]).toBeDefined();
  });

  it("returns 404 for malformed media ids", async () => {
    const response = await app.request("/media/not-a-uuid/card");
    expect(response.status).toBe(404);
  });

  it("serves SPA HTML without caching and treats missing assets as 404", async () => {
    const spaDir = await mkdtemp(join(tmpdir(), "roleplay-spa-test-"));
    await mkdir(join(spaDir, "assets"));
    await writeFile(
      join(spaDir, "index.html"),
      '<!doctype html><html><body><div id="root"></div></body></html>',
    );
    await writeFile(join(spaDir, "assets", "app.js"), "console.log('ok');");
    const spa = createWebApp({
      db: testDb.handle.db,
      config: testConfig(),
      mediaStore: new LocalMediaStore(mediaDir),
      logger: createLogger("silent", 1),
      uiDir: spaDir,
    });
    try {
      const root = await spa.app.request("/");
      expect(root.status).toBe(200);
      expect(root.headers.get("content-type")).toContain("text/html");
      expect(root.headers.get("cache-control")).toBe("no-cache");

      const index = await spa.app.request("/index.html");
      expect(index.headers.get("cache-control")).toBe("no-cache");

      const asset = await spa.app.request("/assets/app.js");
      expect(asset.status).toBe(200);
      expect(asset.headers.get("cache-control")).toContain("immutable");

      const missingAsset = await spa.app.request("/assets/missing.js");
      expect(missingAsset.status).toBe(404);
      expect(missingAsset.headers.get("content-type")).toContain("application/json");
      expect(missingAsset.headers.get("cache-control") ?? "").not.toContain("immutable");

      for (const path of ["/api", "/media", "/assets"]) {
        const response = await spa.app.request(path);
        expect(response.status, path).toBe(404);
        expect(response.headers.get("content-type"), path).toContain("application/json");
      }
    } finally {
      await rm(spaDir, { recursive: true, force: true });
    }
  });

  it("returns 400 for a null session body when a token is configured", async () => {
    const secure = createWebApp({
      db: testDb.handle.db,
      config: testConfig({ apiToken: "test-secret" }),
      mediaStore: new LocalMediaStore(mediaDir),
      logger: createLogger("silent", 1),
    });
    const response = await secure.app.request("/api/session", {
      method: "POST",
      headers: { "content-type": "application/json", origin: "http://127.0.0.1:4317" },
      body: "null",
    });
    expect(response.status).toBe(400);
    const body = (await response.json()) as { error?: { code?: string } };
    expect(body.error?.code).toBe("BAD_REQUEST");
  });

  it("rejects cross-origin session deletion", async () => {
    const response = await app.request("/api/session", {
      method: "DELETE",
      headers: { origin: "https://evil.example" },
    });
    expect(response.status).toBe(403);
  });

  it("reports session state without requiring a token", async () => {
    const response = await app.request("/api/session");
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ tokenRequired: false, authenticated: true });
  });

  it("validates and saves themes and image-policy settings", async () => {
    const { campaign } = await fixture();

    const invalid = await app.request(`/api/campaigns/${campaign.slug}/theme`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        theme: { text: "#000000", background: "#000000" },
      }),
    });
    expect(invalid.status).toBe(400);

    const valid = await app.request(`/api/campaigns/${campaign.slug}/theme`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ theme: { preset: "ember" } }),
    });
    expect(valid.status).toBe(200);
    const saved = (await valid.json()) as { campaign: { theme: { preset: string } } };
    expect(saved.campaign.theme.preset).toBe("ember");

    const settings = await app.request(`/api/campaigns/${campaign.slug}/settings`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ autoImagesEnabled: false }),
    });
    expect(settings.status).toBe(200);
    const updated = (await settings.json()) as {
      campaign: { autoImagesEnabled: boolean; allowAnyImageHost: boolean };
    };
    expect(updated.campaign.autoImagesEnabled).toBe(false);
    expect(updated.campaign.allowAnyImageHost).toBe(false);

    const bypass = await app.request(`/api/campaigns/${campaign.slug}/settings`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ allowAnyImageHost: true }),
    });
    expect(bypass.status).toBe(200);
    const bypassed = (await bypass.json()) as {
      campaign: { autoImagesEnabled: boolean; allowAnyImageHost: boolean };
    };
    expect(bypassed.campaign.allowAnyImageHost).toBe(true);
    expect(bypassed.campaign.autoImagesEnabled).toBe(false);

    const empty = await app.request(`/api/campaigns/${campaign.slug}/settings`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({}),
    });
    expect(empty.status).toBe(400);

    const reenabled = await app.request(`/api/campaigns/${campaign.slug}/settings`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ autoImagesEnabled: true }),
    });
    expect(reenabled.status).toBe(200);
    const reenabledBody = (await reenabled.json()) as {
      campaign: { autoImagesEnabled: boolean; allowAnyImageHost: boolean };
    };
    expect(reenabledBody.campaign.autoImagesEnabled).toBe(true);
    expect(reenabledBody.campaign.allowAnyImageHost).toBe(true);
  });

  it("enforces Host validation and token protection for reads and media", async () => {
    const { campaign } = await fixture();
    const config: AppConfig = {
      databaseUrl: testDb.connectionString,
      mediaDir,
      importDir: mediaDir,
      webHost: "127.0.0.1",
      webPort: 4317,
      apiToken: "test-secret",
      logLevel: "silent",
    };
    const secure = createWebApp({
      db: testDb.handle.db,
      config,
      mediaStore: new LocalMediaStore(mediaDir),
      logger: createLogger("silent", 1),
    });

    const forbiddenHost = await secure.app.request("/api/health", {
      headers: { host: "attacker.example" },
    });
    expect(forbiddenHost.status).toBe(403);

    const sessionState = await secure.app.request("/api/session");
    expect(await sessionState.json()).toEqual({
      tokenRequired: true,
      authenticated: false,
    });

    const unauthorized = await secure.app.request(`/api/campaigns/${campaign.slug}`);
    expect(unauthorized.status).toBe(401);

    const unauthorizedMedia = await secure.app.request(
      "/media/00000000-0000-0000-0000-000000000000/card",
    );
    expect(unauthorizedMedia.status).toBe(401);

    const session = await secure.app.request("/api/session", {
      method: "POST",
      headers: { "content-type": "application/json", origin: "http://127.0.0.1:4317" },
      body: JSON.stringify({ token: "test-secret" }),
    });
    expect(session.status).toBe(200);
    const cookie = session.headers.get("set-cookie")?.split(";")[0];
    expect(cookie).toBeTruthy();

    const authorized = await secure.app.request(`/api/campaigns/${campaign.slug}`, {
      headers: { cookie: cookie! },
    });
    expect(authorized.status).toBe(200);

    const authenticatedState = await secure.app.request("/api/session", {
      headers: { cookie: cookie! },
    });
    expect(await authenticatedState.json()).toEqual({
      tokenRequired: true,
      authenticated: true,
    });
  });

  it("shares one failed-token budget across every token-bearing route", async () => {
    const { campaign } = await fixture();
    const token = "test-token-that-is-long-enough-32chars";
    const secure = createWebApp({
      db: testDb.handle.db,
      config: { ...testConfig(), apiToken: token, imageAllowedHosts: [] },
      mediaStore: new LocalMediaStore(mediaDir),
      logger: createLogger("silent", 1),
    });

    const wrong = { authorization: "Bearer wrong-token" };
    for (let index = 0; index < 4; index += 1) {
      const response = await secure.app.request(`/api/campaigns/${campaign.slug}`, {
        headers: wrong,
      });
      expect(response.status).toBe(401);
    }
    for (let index = 0; index < 3; index += 1) {
      const response = await secure.app.request(
        "/media/00000000-0000-0000-0000-000000000000/card",
        {
          headers: wrong,
        },
      );
      expect(response.status).toBe(401);
    }
    for (let index = 0; index < 3; index += 1) {
      const response = await secure.app.request("/mcp", {
        method: "POST",
        headers: { ...wrong, "content-type": "application/json" },
        body: "{}",
      });
      expect(response.status).toBe(401);
    }

    const limited = await secure.app.request(`/api/campaigns/${campaign.slug}`, {
      headers: wrong,
    });
    expect(limited.status).toBe(429);
    expect(limited.headers.get("retry-after")).toBeTruthy();

    // A correct token wins over an exhausted failure budget and resets it.
    const correct = await secure.app.request(`/api/campaigns/${campaign.slug}`, {
      headers: { authorization: `Bearer ${token}` },
    });
    expect(correct.status).toBe(200);
    const afterReset = await secure.app.request(`/api/campaigns/${campaign.slug}`, {
      headers: wrong,
    });
    expect(afterReset.status).toBe(401);
  });

  it("uses the trusted-proxy hop appended by the proxy, not the leftmost client value", async () => {
    const { campaign } = await fixture();
    const token = "test-token-that-is-long-enough-32chars";
    const secure = createWebApp({
      db: testDb.handle.db,
      config: {
        ...testConfig(),
        apiToken: token,
        trustProxy: true,
        trustProxyHops: 1,
        imageAllowedHosts: [],
      },
      mediaStore: new LocalMediaStore(mediaDir),
      logger: createLogger("silent", 1),
    });

    for (let index = 0; index < 10; index += 1) {
      const response = await secure.app.request(`/api/campaigns/${campaign.slug}`, {
        headers: {
          authorization: "Bearer wrong-token",
          "x-forwarded-for": `10.0.0.${index}, 203.0.113.9`,
        },
      });
      expect(response.status).toBe(401);
    }
    const limited = await secure.app.request(`/api/campaigns/${campaign.slug}`, {
      headers: {
        authorization: "Bearer wrong-token",
        "x-forwarded-for": "10.0.0.99, 203.0.113.9",
      },
    });
    expect(limited.status).toBe(429);

    const otherClient = await secure.app.request(`/api/campaigns/${campaign.slug}`, {
      headers: {
        authorization: "Bearer wrong-token",
        "x-forwarded-for": "10.0.0.1, 203.0.113.10",
      },
    });
    expect(otherClient.status).toBe(401);
  });

  it("protects the HTTP MCP endpoint with the API token", async () => {
    const config: AppConfig = {
      databaseUrl: testDb.connectionString,
      mediaDir,
      importDir: mediaDir,
      webHost: "127.0.0.1",
      webPort: 4317,
      apiToken: "test-secret",
      logLevel: "silent",
    };
    const secure = createWebApp({
      db: testDb.handle.db,
      config,
      mediaStore: new LocalMediaStore(mediaDir),
      logger: createLogger("silent", 1),
    });
    const payload = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" });

    const unauthorized = await secure.app.request("/mcp", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: payload,
    });
    expect(unauthorized.status).toBe(401);

    const authorized = await secure.app.request("/mcp", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
        authorization: "Bearer test-secret",
      },
      body: payload,
    });
    expect(authorized.status).toBe(200);
    const result = (await authorized.json()) as { result?: { tools?: unknown[] } };
    expect(result.result?.tools?.length).toBe(41);

    const crossOrigin = await secure.app.request("/mcp", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
        authorization: "Bearer test-secret",
        origin: "http://attacker.example:4317",
      },
      body: payload,
    });
    expect(crossOrigin.status).toBe(403);
  });

  it("marks token-protected media private", async () => {
    const { campaign, pc } = await fixture();
    const config: AppConfig = {
      databaseUrl: testDb.connectionString,
      mediaDir,
      importDir: mediaDir,
      webHost: "127.0.0.1",
      webPort: 4317,
      apiToken: "test-secret",
      logLevel: "silent",
    };
    const secure = createWebApp({
      db: testDb.handle.db,
      config,
      mediaStore: new LocalMediaStore(mediaDir),
      logger: createLogger("silent", 1),
    });
    const session = await secure.app.request("/api/session", {
      method: "POST",
      headers: { "content-type": "application/json", origin: "http://127.0.0.1:4317" },
      body: JSON.stringify({ token: "test-secret" }),
    });
    const cookie = session.headers.get("set-cookie")?.split(";")[0];
    expect(cookie).toBeTruthy();

    const image = await sharp({
      create: {
        width: 400,
        height: 600,
        channels: 4,
        background: { r: 40, g: 80, b: 120, alpha: 1 },
      },
    })
      .png()
      .toBuffer();
    const form = new FormData();
    form.set("campaign", campaign.slug);
    form.set("entityType", "character");
    form.set("entity", pc.id);
    form.set("file", new File([new Uint8Array(image)], "private.png", { type: "image/png" }));

    const upload = await secure.app.request("/api/images", {
      method: "POST",
      headers: { cookie: cookie! },
      body: form,
    });
    expect(upload.status).toBe(201);
    const uploaded = (await upload.json()) as { image: { variants: Record<string, string> } };
    const mediaUrlValue = uploaded.image.variants.card!;

    const unauthorized = await secure.app.request(mediaUrlValue);
    expect(unauthorized.status).toBe(401);

    const media = await secure.app.request(mediaUrlValue, { headers: { cookie: cookie! } });
    expect(media.status).toBe(200);
    expect(media.headers.get("cache-control")).toContain("private");
    expect(media.headers.get("vary")).toContain("authorization");
  });

  it("allows mutations from an allowlisted proxy origin", async () => {
    const { campaign } = await fixture();
    const config: AppConfig = {
      databaseUrl: testDb.connectionString,
      mediaDir,
      importDir: mediaDir,
      webHost: "127.0.0.1",
      webPort: 4317,
      allowedHosts: ["codex.example"],
      allowedOrigins: ["https://codex.example"],
      logLevel: "silent",
    };
    const proxied = createWebApp({
      db: testDb.handle.db,
      config,
      mediaStore: new LocalMediaStore(mediaDir),
      logger: createLogger("silent", 1),
    });

    const allowed = await proxied.app.request(`/api/campaigns/${campaign.slug}/theme`, {
      method: "PATCH",
      headers: {
        host: "codex.example",
        origin: "https://codex.example",
        "content-type": "application/json",
      },
      body: JSON.stringify({ theme: { preset: "ember" } }),
    });
    expect(allowed.status).toBe(200);

    const denied = await proxied.app.request(`/api/campaigns/${campaign.slug}/theme`, {
      method: "PATCH",
      headers: {
        host: "codex.example",
        origin: "https://evil.example",
        "content-type": "application/json",
      },
      body: JSON.stringify({ theme: { preset: "ember" } }),
    });
    expect(denied.status).toBe(403);

    const wrongPort = await proxied.app.request(`/api/campaigns/${campaign.slug}/theme`, {
      method: "PATCH",
      headers: {
        host: "codex.example",
        origin: "https://codex.example:8443",
        "content-type": "application/json",
      },
      body: JSON.stringify({ theme: { preset: "ember" } }),
    });
    expect(wrongPort.status).toBe(403);
  });

  it("rejects non-default origin ports when no explicit origins are configured", async () => {
    const { campaign } = await fixture();
    const config: AppConfig = {
      databaseUrl: testDb.connectionString,
      mediaDir,
      importDir: mediaDir,
      webHost: "127.0.0.1",
      webPort: 4317,
      allowedHosts: ["codex.example"],
      logLevel: "silent",
    };
    const proxied = createWebApp({
      db: testDb.handle.db,
      config,
      mediaStore: new LocalMediaStore(mediaDir),
      logger: createLogger("silent", 1),
    });

    const blocked = await proxied.app.request(`/api/campaigns/${campaign.slug}/theme`, {
      method: "PATCH",
      headers: {
        host: "codex.example",
        origin: "https://codex.example:8443",
        "content-type": "application/json",
      },
      body: JSON.stringify({ theme: { preset: "ember" } }),
    });
    expect(blocked.status).toBe(403);

    const allowed = await proxied.app.request(`/api/campaigns/${campaign.slug}/theme`, {
      method: "PATCH",
      headers: {
        host: "codex.example",
        origin: "https://codex.example",
        "content-type": "application/json",
      },
      body: JSON.stringify({ theme: { preset: "ember" } }),
    });
    expect(allowed.status).toBe(200);
  });

  it("does not trust spoofed forwarded addresses unless proxy trust is enabled", async () => {
    const config: AppConfig = {
      databaseUrl: testDb.connectionString,
      mediaDir,
      importDir: mediaDir,
      webHost: "127.0.0.1",
      webPort: 4317,
      logLevel: "silent",
    };
    const local = createWebApp({
      db: testDb.handle.db,
      config,
      mediaStore: new LocalMediaStore(mediaDir),
      logger: createLogger("silent", 1),
    });
    const statuses: number[] = [];
    for (let index = 1; index <= 15; index += 1) {
      const response = await local.app.request("/api/images", {
        headers: { "x-forwarded-for": `10.0.0.${index}` },
      });
      statuses.push(response.status);
    }
    expect(statuses.at(-1)).toBe(429);

    const trusting = createWebApp({
      db: testDb.handle.db,
      config: { ...config, trustProxy: true },
      mediaStore: new LocalMediaStore(mediaDir),
      logger: createLogger("silent", 1),
    });
    for (let index = 1; index <= 15; index += 1) {
      const response = await trusting.app.request("/api/images", {
        headers: { "x-forwarded-for": `10.0.0.${index}` },
      });
      expect(response.status).toBe(404);
    }
  });

  it("scopes the docs CSP and publishes media routes in OpenAPI", async () => {
    const home = await app.request("/");
    expect(home.headers.get("content-security-policy")).toContain("script-src 'self'");
    expect(home.headers.get("content-security-policy")).not.toContain("cdn.jsdelivr.net");

    const docs = await app.request("/api/docs");
    const docsCsp = docs.headers.get("content-security-policy") ?? "";
    expect(docsCsp).toMatch(/script-src 'self' 'nonce-/);
    expect(docsCsp).not.toContain("cdn.jsdelivr.net");
    expect(docsCsp).not.toContain("script-src 'self' 'unsafe-inline'");
    const docsHtml = await docs.text();
    expect(docsHtml).toContain("/api/docs/scalar.js");
    expect(docsHtml).not.toContain("jsdelivr");
    const scalar = await app.request("/api/docs/scalar.js");
    expect(scalar.status).toBe(200);
    expect(scalar.headers.get("content-type")).toContain("javascript");

    const specResponse = await app.request("/api/openapi.json");
    expect(specResponse.status).toBe(200);
    const spec = (await specResponse.json()) as {
      paths: Record<string, unknown>;
      components?: { securitySchemes?: Record<string, unknown> };
    };
    expect(spec.paths["/api/images"]).toBeDefined();
    expect(spec.paths["/media/{mediaId}/{variant}"]).toBeDefined();
    expect(spec.components?.securitySchemes?.bearerAuth).toBeDefined();
  });

  it("accepts a valid image larger than the JSON body limit", async () => {
    const { campaign, pc } = await fixture();
    const width = 1400;
    const raw = Buffer.alloc(width * width * 4);
    randomFillSync(raw);
    const image = await sharp(raw, {
      raw: { width, height: width, channels: 4 },
    })
      .png()
      .toBuffer();
    expect(image.byteLength).toBeGreaterThan(2 * 1024 * 1024);

    const form = new FormData();
    form.set("campaign", campaign.slug);
    form.set("entityType", "character");
    form.set("entity", pc.name);
    form.set("file", new File([new Uint8Array(image)], "large.png", { type: "image/png" }));

    const upload = await app.request("/api/images", { method: "POST", body: form });
    expect(upload.status).toBe(201);
  }, 60_000);

  it("rejects malformed pagination cursors", async () => {
    const { campaign } = await fixture();
    const responses = await Promise.all([
      app.request(`/api/campaigns/${campaign.slug}/characters?cursor=e30`),
      app.request(`/api/campaigns/${campaign.slug}/events?cursor=e30`),
      app.request(`/api/campaigns/${campaign.slug}/factions?cursor=e30`),
      app.request(`/api/campaigns/${campaign.slug}/items?cursor=e30`),
      app.request(`/api/campaigns/${campaign.slug}/skills?cursor=e30`),
    ]);
    for (const response of responses) {
      expect(response.status).toBe(400);
      const body = (await response.json()) as { error?: { code?: string } };
      expect(body.error?.code).toBe("BAD_REQUEST");
    }
  });

  it("serves a lightweight campaign meta document", async () => {
    const { campaign } = await fixture();
    const response = await app.request(`/api/campaigns/${campaign.slug}/meta`);
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      slug: string;
      theme: { preset: string };
      description?: unknown;
      storySoFar?: unknown;
      playerCharacters?: unknown;
    };
    expect(body.slug).toBe(campaign.slug);
    expect(body.theme.preset).toBe("slate");
    expect(body.description).toBeUndefined();
    expect(body.storySoFar).toBeUndefined();
    expect(body.playerCharacters).toBeUndefined();
  });

  it("uploads and removes a player character portrait through the UI endpoint", async () => {
    const { campaign, pc } = await fixture();
    const image = await sharp({
      create: {
        width: 500,
        height: 700,
        channels: 4,
        background: { r: 120, g: 90, b: 60, alpha: 1 },
      },
    })
      .png()
      .toBuffer();

    const form = new FormData();
    form.set("campaign", campaign.slug);
    form.set("entityType", "character");
    form.set("entity", pc.name);
    form.set("file", new File([new Uint8Array(image)], "portrait.png", { type: "image/png" }));

    const upload = await app.request("/api/images", { method: "POST", body: form });
    expect(upload.status).toBe(201);
    const uploaded = (await upload.json()) as { image: { variants: Record<string, string> } };
    const cardUrl = uploaded.image.variants.card;
    expect(cardUrl).toContain("/media/");

    const mediaResponse = await app.request(cardUrl!);
    expect(mediaResponse.status).toBe(200);
    expect(mediaResponse.headers.get("content-type")).toBe("image/webp");
    expect(mediaResponse.headers.get("cache-control")).toContain("public");
    expect(mediaResponse.headers.get("vary")).toContain("cookie");
    const etag = mediaResponse.headers.get("etag");
    expect(etag).toBeTruthy();
    const notModified = await app.request(cardUrl!, {
      headers: { "if-none-match": etag! },
    });
    expect(notModified.status).toBe(304);
    expect(notModified.headers.get("cache-control")).toContain("public");
    expect(notModified.headers.get("etag")).toBe(etag);

    const weakNotModified = await app.request(cardUrl!, {
      headers: { "if-none-match": `W/${etag}` },
    });
    expect(weakNotModified.status).toBe(304);

    const listNotModified = await app.request(cardUrl!, {
      headers: { "if-none-match": `"other", ${etag}` },
    });
    expect(listNotModified.status).toBe(304);

    const detailResponse = await app.request(
      `/api/campaigns/${campaign.slug}/characters/${encodeURIComponent(pc.name)}`,
    );
    const detail = (await detailResponse.json()) as {
      character: { imageUrl: string | null };
    };
    expect(detail.character.imageUrl).toBe(cardUrl);

    const remove = await app.request(
      `/api/campaigns/${campaign.slug}/images/character/${encodeURIComponent(pc.name)}`,
      { method: "DELETE" },
    );
    expect(remove.status).toBe(200);
    const clearedResponse = await app.request(
      `/api/campaigns/${campaign.slug}/characters/${encodeURIComponent(pc.name)}`,
    );
    const cleared = (await clearedResponse.json()) as {
      character: { imageUrl: string | null };
    };
    expect(cleared.character.imageUrl).toBeNull();
  });
});
