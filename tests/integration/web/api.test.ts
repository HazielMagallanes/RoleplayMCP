import { describe, expect, it } from "vitest";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { LocalMediaStore, createFaction, createLogger } from "@roleplay/core";
import { createWebApp } from "@roleplay/web/app";
import { suite, mediaDir, app, fixture, testConfig } from "./support.js";

describe("web api", () => {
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
    await createFaction(suite.handle.db, { campaign: campaign.id, name: "Alpha" });
    await createFaction(suite.handle.db, { campaign: campaign.id, name: "Beta" });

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

  it("serves SPA HTML without caching and treats missing assets as 404", async () => {
    const spaDir = await mkdtemp(join(tmpdir(), "roleplay-spa-test-"));
    await mkdir(join(spaDir, "assets"));
    await writeFile(
      join(spaDir, "index.html"),
      '<!doctype html><html><body><div id="root"></div></body></html>',
    );
    await writeFile(join(spaDir, "assets", "app.js"), "console.log('ok');");
    const spa = createWebApp({
      db: suite.handle.db,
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
      db: suite.handle.db,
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

    const hosts = await app.request(`/api/campaigns/${campaign.slug}/settings`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        imageAllowedHosts: [" CDN.Example.com ", "cdn.example.com", "*.Images.Example.org"],
      }),
    });
    expect(hosts.status).toBe(200);
    const hostsBody = (await hosts.json()) as {
      campaign: {
        autoImagesEnabled: boolean;
        allowAnyImageHost: boolean;
        imageAllowedHosts: string[];
      };
    };
    expect(hostsBody.campaign.imageAllowedHosts).toEqual([
      "cdn.example.com",
      "*.images.example.org",
    ]);
    expect(hostsBody.campaign.allowAnyImageHost).toBe(true);
    expect(hostsBody.campaign.autoImagesEnabled).toBe(false);

    const badHost = await app.request(`/api/campaigns/${campaign.slug}/settings`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ imageAllowedHosts: ["https://evil.example/x.png"] }),
    });
    expect(badHost.status).toBe(400);

    const clearedHosts = await app.request(`/api/campaigns/${campaign.slug}/settings`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ imageAllowedHosts: [] }),
    });
    expect(clearedHosts.status).toBe(200);
    const clearedBody = (await clearedHosts.json()) as {
      campaign: { imageAllowedHosts: string[]; allowAnyImageHost: boolean };
    };
    expect(clearedBody.campaign.imageAllowedHosts).toEqual([]);
    expect(clearedBody.campaign.allowAnyImageHost).toBe(true);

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
});
