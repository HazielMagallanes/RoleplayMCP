import { HTTPException } from "hono/http-exception";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  AppError,
  LocalMediaStore,
  createCampaign,
  createCharacter,
  createFaction,
  createItem,
  createLogger,
  createSkill,
  recordEvent,
  setWorldSection,
  type AppConfig,
} from "@roleplay/core";
import { createWebApp } from "../src/app.js";
import type { WebAppOptions } from "../src/types.js";
import { startTestDatabase, type TestDatabase } from "../../core/test/test-db.js";

let testDb: TestDatabase;
let mediaDir: string;

beforeAll(async () => {
  testDb = await startTestDatabase();
  mediaDir = await mkdtemp(join(tmpdir(), "roleplay-web-boundaries-"));
}, 120_000);

afterAll(async () => {
  await testDb.stop();
  await rm(mediaDir, { recursive: true, force: true });
}, 60_000);

beforeEach(async () => {
  await testDb.reset();
}, 30_000);

function config(overrides: Partial<AppConfig> = {}): AppConfig {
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

function makeApp(
  overrides: Partial<AppConfig> = {},
  extra: Partial<Pick<WebAppOptions, "uiDir" | "authFailureLimiter" | "desktop" | "serveUi">> = {},
) {
  return createWebApp({
    db: testDb.handle.db,
    config: config(overrides),
    mediaStore: new LocalMediaStore(mediaDir),
    logger: createLogger("silent", 1),
    ...extra,
  }).app;
}

async function seedCampaign() {
  const db = testDb.handle.db;
  const campaign = await createCampaign(db, { name: "Boundary Crown" });
  const kael = await createCharacter(db, { campaign: campaign.id, name: "Kael", role: "pc" });
  const faction = await createFaction(db, { campaign: campaign.id, name: "Harbor Guild" });
  await createItem(db, {
    campaign: campaign.id,
    name: "Guild token",
    type: "trinket",
    rarity: "rare",
  });
  await createSkill(db, { campaign: campaign.id, name: "Shadowstep" });
  await recordEvent(db, {
    campaign: campaign.id,
    title: "Dock favor",
    summary: "Kael helps the Harbor Guild.",
    participants: ["Kael"],
    factions: ["Harbor Guild"],
    kind: "scene",
  });
  await setWorldSection(db, {
    campaign: campaign.id,
    title: "Current situation",
    content: "The docks are flooded.",
  });
  return { campaign, kael, faction };
}

describe("read route query combinations", () => {
  it("serves filtered items, skills, factions, events and world sections", async () => {
    const app = makeApp();
    const { campaign, kael, faction } = await seedCampaign();
    const slug = campaign.slug;

    const items = await app.request(
      `/api/campaigns/${slug}/items?q=token&type=trinket&rarity=rare&limit=10`,
    );
    expect(items.status).toBe(200);
    expect(((await items.json()) as { items: unknown[] }).items).toHaveLength(1);

    const skills = await app.request(`/api/campaigns/${slug}/skills?limit=10`);
    expect(skills.status).toBe(200);
    expect(((await skills.json()) as { items: { name: string }[] }).items[0]?.name).toBe(
      "Shadowstep",
    );

    const factionDetail = await app.request(
      `/api/campaigns/${slug}/factions/${encodeURIComponent(faction.name)}`,
    );
    expect(factionDetail.status).toBe(200);
    const factionBody = (await factionDetail.json()) as {
      faction: { name: string };
      events: { title: string }[];
    };
    expect(factionBody.faction.name).toBe("Harbor Guild");
    expect(factionBody.events.map((event) => event.title)).toEqual(["Dock favor"]);

    const events = await app.request(
      `/api/campaigns/${slug}/events?character=Kael&faction=Harbor%20Guild&kind=scene&q=favor&includeTurns=false&limit=5`,
    );
    expect(events.status).toBe(200);
    expect(((await events.json()) as { items: unknown[] }).items).toHaveLength(1);

    const turns = await app.request(`/api/campaigns/${slug}/events?includeTurns=true&limit=5`);
    expect(turns.status).toBe(200);
    const turnsBody = (await turns.json()) as { items: unknown[] };
    expect(Array.isArray(turnsBody.items)).toBe(true);

    const memberEvents = await app.request(
      `/api/campaigns/${slug}/events?character=${kael.id}&faction=${faction.id}`,
    );
    expect(memberEvents.status).toBe(200);
    expect(((await memberEvents.json()) as { items: unknown[] }).items).toHaveLength(1);

    const world = await app.request(`/api/campaigns/${slug}/world`);
    expect(world.status).toBe(200);
    const worldBody = (await world.json()) as {
      sections: { title: string }[];
      truncated?: string[];
    };
    expect(worldBody.sections.map((section) => section.title)).toEqual(["Current situation"]);
    expect(worldBody.truncated).toBeUndefined();
  });

  it("passes role, status and search filters to character listing", async () => {
    const app = makeApp();
    const { campaign } = await seedCampaign();
    const response = await app.request(
      `/api/campaigns/${campaign.slug}/characters?role=pc&status=alive&q=Kael`,
    );
    expect(response.status).toBe(200);
    const body = (await response.json()) as { items: { name: string }[] };
    expect(body.items.map((item) => item.name)).toEqual(["Kael"]);
  });

  it("marks capped campaign and world section listings as truncated", async () => {
    const app = makeApp();
    const { campaign } = await seedCampaign();
    await testDb.handle.sql.unsafe(`
      insert into campaigns (id, name, slug, theme)
      select gen_random_uuid(), 'Bulk ' || g, 'bulk-web-' || g, '{}'::jsonb
      from generate_series(1, 201) g
    `);
    await testDb.handle.sql.unsafe(`
      insert into world_sections (id, campaign_id, key, title, content, sort_order)
      select gen_random_uuid(), '${campaign.id}', 'bulk-section-' || g, 'Section ' || g, 'Content', g
      from generate_series(1, 201) g
    `);
    const campaignsResponse = await app.request("/api/campaigns");
    expect(campaignsResponse.status).toBe(200);
    const campaigns = (await campaignsResponse.json()) as {
      campaigns: unknown[];
      truncated?: string[];
    };
    expect(campaigns.campaigns).toHaveLength(200);
    expect(campaigns.truncated).toContain("campaigns");

    const worldResponse = await app.request(`/api/campaigns/${campaign.slug}/world`);
    expect(worldResponse.status).toBe(200);
    const world = (await worldResponse.json()) as {
      sections: unknown[];
      truncated?: string[];
    };
    expect(world.sections).toHaveLength(200);
    expect(world.truncated).toContain("worldSections");
  });

  it("returns 404 for a well-formed media URL with no stored image", async () => {
    const response = await makeApp().request("/media/00000000-0000-4000-8000-000000000000/card");
    expect(response.status).toBe(404);
    expect(((await response.json()) as { error: { code: string } }).error.code).toBe("NOT_FOUND");
  });
});

describe("session endpoint boundaries", () => {
  const token = "web-boundaries-token-0123456789abcdef";

  it("rejects malformed or tokenless session bodies and clears sessions safely", async () => {
    const app = makeApp({ apiToken: token });
    const malformed = await app.request("/api/session", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{",
    });
    expect(malformed.status).toBe(400);
    expect(((await malformed.json()) as { error: { message: string } }).error.message).toBe(
      "A JSON body is required.",
    );

    const tokenless = await app.request("/api/session", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{}",
    });
    expect(tokenless.status).toBe(400);
    expect(((await tokenless.json()) as { error: { message: string } }).error.message).toBe(
      "A JSON body with a token is required.",
    );

    const cleared = await app.request("/api/session", { method: "DELETE" });
    expect(cleared.status).toBe(200);
    expect(cleared.headers.get("set-cookie")).toContain("roleplay_session=");
  });

  it("rejects an individual wrong session token with 401 before the failure budget is exhausted", async () => {
    const app = makeApp({ apiToken: token });
    const response = await app.request("/api/session", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ token: "wrong-token" }),
    });
    expect(response.status).toBe(401);
    expect(((await response.json()) as { error: { code: string } }).error.code).toBe(
      "UNAUTHORIZED",
    );
  });

  it("reports rate limiting on session reads and writes once the shared token budget is exhausted", async () => {
    const app = makeApp({ apiToken: token });
    for (let index = 0; index < 10; index += 1) {
      const failure = await app.request("/api/campaigns", {
        headers: { authorization: "Bearer wrong-token" },
      });
      expect(failure.status).toBe(401);
    }
    const sessionRead = await app.request("/api/session", {
      headers: { authorization: "Bearer wrong-token" },
    });
    expect(sessionRead.status).toBe(429);
    expect(sessionRead.headers.get("retry-after")).toBeTruthy();

    const sessionWrite = await app.request("/api/session", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ token: "wrong-token" }),
    });
    expect(sessionWrite.status).toBe(429);
    expect(sessionWrite.headers.get("retry-after")).toBeTruthy();
  });
});

describe("multipart and deletion validation", () => {
  it("returns actionable 400s for missing files, entity fields, campaigns and invalid entity types", async () => {
    const app = makeApp();
    const { campaign } = await seedCampaign();
    const slug = campaign.slug;

    const missingFile = new FormData();
    missingFile.set("campaign", slug);
    missingFile.set("entityType", "character");
    missingFile.set("entity", "Kael");
    const noFile = await app.request("/api/images", { method: "POST", body: missingFile });
    expect(noFile.status).toBe(400);
    expect(((await noFile.json()) as { error: { message: string } }).error.message).toContain(
      "file",
    );

    const file = new File([new Uint8Array([1, 2, 3])], "portrait.png", { type: "image/png" });

    const badType = new FormData();
    badType.set("campaign", slug);
    badType.set("entityType", "spaceship");
    badType.set("entity", "Kael");
    badType.set("file", file);
    const invalidType = await app.request("/api/images", { method: "POST", body: badType });
    expect(invalidType.status).toBe(400);
    expect(((await invalidType.json()) as { error: { message: string } }).error.message).toBe(
      "Unknown image entity type.",
    );

    const noEntity = new FormData();
    noEntity.set("campaign", slug);
    noEntity.set("entityType", "character");
    noEntity.set("file", file);
    const missingEntity = await app.request("/api/images", { method: "POST", body: noEntity });
    expect(missingEntity.status).toBe(400);
    expect(((await missingEntity.json()) as { error: { message: string } }).error.message).toBe(
      "Entity is required.",
    );

    const noCampaign = new FormData();
    noCampaign.set("entityType", "character");
    noCampaign.set("entity", "Kael");
    noCampaign.set("file", new File([new Uint8Array([1])], "portrait.png", { type: "image/png" }));
    const missingCampaign = await app.request("/api/images", {
      method: "POST",
      body: noCampaign,
    });
    expect(missingCampaign.status).toBe(400);
    expect(((await missingCampaign.json()) as { error: { message: string } }).error.message).toBe(
      "Campaign is required.",
    );

    const invalidDelete = await app.request(`/api/campaigns/${slug}/images/spaceship/Kael`, {
      method: "DELETE",
    });
    expect(invalidDelete.status).toBe(400);
    expect(((await invalidDelete.json()) as { error: { message: string } }).error.message).toBe(
      "Unknown image entity type.",
    );
  });

  it("rejects a malformed multipart body before reading fields", async () => {
    const app = makeApp();
    const response = await app.request("/api/images", {
      method: "POST",
      headers: { "content-type": "multipart/form-data; boundary=broken" },
      body: "--not-the-boundary",
    });
    expect(response.status).toBe(400);
    expect(((await response.json()) as { error: { message: string } }).error.message).toMatch(
      /multipart|file/i,
    );
  });
});

describe("middleware and error boundary edges", () => {
  it("maps HTTP exceptions, app errors, busy databases and unknown failures", async () => {
    const app = makeApp({}, { uiDir: join(mediaDir, "missing-ui") });
    app.get("/api/test/http/:status", (c) => {
      const status = Number(c.req.param("status")) as ContentfulStatusCode;
      throw new HTTPException(status, { message: "" });
    });
    app.get("/api/test/http-message", () => {
      throw new HTTPException(400, { message: "Custom HTTP error." });
    });
    app.get("/api/test/app-ambiguous", () => {
      throw new AppError("AMBIGUOUS", "Multiple matches.", {
        candidates: [{ id: "one", name: "Kael" }],
      });
    });
    app.get("/api/test/app-plain", () => {
      throw new AppError("NOT_FOUND", "Nothing here.");
    });
    app.get("/api/test/busy", () => {
      throw Object.assign(new Error("Database busy."), { code: "55P03" });
    });
    app.get("/api/test/unhandled", () => {
      throw new Error("Unexpected failure.");
    });

    const expectations: [number, string, string][] = [
      [400, "BAD_REQUEST", "Request failed with HTTP 400."],
      [401, "UNAUTHORIZED", "Request failed with HTTP 401."],
      [403, "FORBIDDEN", "Request failed with HTTP 403."],
      [404, "NOT_FOUND", "Request failed with HTTP 404."],
      [405, "METHOD_NOT_ALLOWED", "Request failed with HTTP 405."],
      [409, "CONFLICT", "Request failed with HTTP 409."],
      [413, "PAYLOAD_TOO_LARGE", "Request body is too large."],
      [415, "UNSUPPORTED_MEDIA_TYPE", "Unsupported media type."],
      [500, "INTERNAL", "The server failed unexpectedly."],
    ];
    const anyString = expect.any(String) as unknown;
    for (const [status, code, message] of expectations) {
      const response = await app.request(`/api/test/http/${status}`);
      expect(response.status, String(status)).toBe(status);
      expect((await response.json()) as unknown, String(status)).toEqual({
        error: { code, message, requestId: anyString },
      });
    }

    const custom = await app.request("/api/test/http-message");
    expect(custom.status).toBe(400);
    expect((await custom.json()) as unknown).toEqual({
      error: {
        code: "BAD_REQUEST",
        message: "Custom HTTP error.",
        requestId: anyString,
      },
    });

    const ambiguousResponse = await app.request("/api/test/app-ambiguous");
    expect(ambiguousResponse.status).toBe(409);
    expect((await ambiguousResponse.json()) as unknown).toEqual({
      error: {
        code: "AMBIGUOUS",
        message: "Multiple matches.",
        requestId: anyString,
        candidates: [{ id: "one", name: "Kael" }],
      },
    });

    const plainResponse = await app.request("/api/test/app-plain");
    expect(plainResponse.status).toBe(404);
    expect((await plainResponse.json()) as unknown).toEqual({
      error: {
        code: "NOT_FOUND",
        message: "Nothing here.",
        requestId: anyString,
      },
    });

    const busy = await app.request("/api/test/busy");
    expect(busy.status).toBe(503);
    expect((await busy.json()) as unknown).toEqual({
      error: {
        code: "SERVICE_UNAVAILABLE",
        message: "The database is busy; retry shortly.",
        requestId: anyString,
      },
    });

    const unhandled = await app.request("/api/test/unhandled");
    expect(unhandled.status).toBe(500);
    expect((await unhandled.json()) as unknown).toEqual({
      error: {
        code: "INTERNAL",
        message: "The server failed unexpectedly.",
        requestId: anyString,
      },
    });
  });

  it("does not cache empty static or SPA responses and rejects a missing Host in production", async () => {
    const app = makeApp({}, { uiDir: join(mediaDir, "missing-ui") });
    app.get("/assets/empty", (c) => c.body(null, 204));
    app.get("/empty", (c) => c.body(null, 204));
    const asset = await app.request("/assets/empty");
    expect(asset.status).toBe(204);
    expect(asset.headers.get("cache-control")).toBeNull();
    const empty = await app.request("/empty");
    expect(empty.status).toBe(204);
    expect(empty.headers.get("cache-control")).toBeNull();

    const previous = process.env.NODE_ENV;
    process.env.NODE_ENV = "production";
    try {
      const rejected = await app.request("/api/session");
      expect(rejected.status).toBe(403);
    } finally {
      process.env.NODE_ENV = previous;
    }
  });

  it("serves desktop API mode with Tauri CORS, preflight and no static UI", async () => {
    const app = makeApp({}, { desktop: true, serveUi: false });
    const plain = await app.request("/api/session");
    expect(plain.status).toBe(200);
    expect(plain.headers.get("access-control-allow-origin")).toBeNull();

    const session = await app.request("/api/session", {
      headers: { origin: "tauri://localhost" },
    });
    expect(session.status).toBe(200);
    expect(session.headers.get("access-control-allow-origin")).toBe("tauri://localhost");
    expect(session.headers.get("vary")).toContain("Origin");

    const preflight = await app.request("/api/campaigns/demo/settings", {
      method: "OPTIONS",
      headers: {
        origin: "http://tauri.localhost",
        "access-control-request-method": "PATCH",
        "access-control-request-headers": "content-type",
      },
    });
    expect(preflight.status).toBe(204);
    expect(preflight.headers.get("access-control-allow-origin")).toBe("http://tauri.localhost");
    expect(preflight.headers.get("access-control-allow-methods")).toContain("PATCH");
    expect(preflight.headers.get("access-control-allow-headers")).toContain("content-type");
    expect(preflight.headers.get("access-control-max-age")).toBe("600");

    const blocked = await app.request("/api/campaigns/demo/settings", {
      method: "OPTIONS",
      headers: { origin: "https://evil.example" },
    });
    expect(blocked.status).not.toBe(204);
    expect(blocked.headers.get("access-control-allow-origin")).toBeNull();

    const evilMutation = await app.request("/api/session", {
      method: "DELETE",
      headers: { origin: "https://evil.example" },
    });
    expect(evilMutation.status).toBe(403);

    const mutation = await app.request("/api/campaigns/missing/settings", {
      method: "PATCH",
      headers: { origin: "tauri://localhost", "content-type": "application/json" },
      body: JSON.stringify({ autoImagesEnabled: false }),
    });
    expect(mutation.status).toBe(404);

    const root = await app.request("/");
    expect(root.status).toBe(404);
  });

  it("serves the OpenAPI document and Scalar bundle from their caches", async () => {
    const app = makeApp();
    const firstSpec = await app.request("/api/openapi.json");
    expect(firstSpec.status).toBe(200);
    const secondSpec = await app.request("/api/openapi.json");
    expect(secondSpec.status).toBe(200);
    expect(await secondSpec.json()).toEqual(await firstSpec.json());

    const firstBundle = await app.request("/api/docs/scalar.js");
    expect(firstBundle.status).toBe(200);
    expect(firstBundle.headers.get("content-type")).toContain("javascript");
    const secondBundle = await app.request("/api/docs/scalar.js");
    expect(secondBundle.status).toBe(200);
    expect(await secondBundle.text()).toContain("Scalar");

    const docs = await app.request("/api/docs");
    expect(docs.status).toBe(200);
    expect(docs.headers.get("content-type")).toContain("text/html");
    const cachedDocs = await app.request("/api/docs");
    expect(cachedDocs.status).toBe(200);
    expect(await cachedDocs.text()).toContain("scalar.js");
  });
});
