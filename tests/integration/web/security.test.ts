import { describe, expect, it } from "vitest";
import { LocalMediaStore, createLogger, type AppConfig } from "@roleplay/core";
import { createWebApp } from "@roleplay/web/app";
import { suite, mediaDir, app, fixture, testConfig } from "./support.js";

describe("web security", () => {
  it("enforces Host validation and token protection for reads and media", async () => {
    const { campaign } = await fixture();
    const config: AppConfig = {
      databaseUrl: suite.connectionString,
      mediaDir,
      importDir: mediaDir,
      webHost: "127.0.0.1",
      webPort: 4317,
      apiToken: "test-secret",
      logLevel: "silent",
    };
    const secure = createWebApp({
      db: suite.handle.db,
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
      db: suite.handle.db,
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
      db: suite.handle.db,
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
      databaseUrl: suite.connectionString,
      mediaDir,
      importDir: mediaDir,
      webHost: "127.0.0.1",
      webPort: 4317,
      apiToken: "test-secret",
      logLevel: "silent",
    };
    const secure = createWebApp({
      db: suite.handle.db,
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
      databaseUrl: suite.connectionString,
      mediaDir,
      importDir: mediaDir,
      webHost: "127.0.0.1",
      webPort: 4317,
      apiToken: "test-secret",
      logLevel: "silent",
    };
    const secure = createWebApp({
      db: suite.handle.db,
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

    const image = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAoAAAAKCAYAAACNMs+9AAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAFklEQVQYlWMQkdP4TwxmGFUoQtfgAQBnLYbFEKfWTwAAAABJRU5ErkJggg==",
      "base64",
    );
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
      databaseUrl: suite.connectionString,
      mediaDir,
      importDir: mediaDir,
      webHost: "127.0.0.1",
      webPort: 4317,
      allowedHosts: ["codex.example"],
      allowedOrigins: ["https://codex.example"],
      logLevel: "silent",
    };
    const proxied = createWebApp({
      db: suite.handle.db,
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
      databaseUrl: suite.connectionString,
      mediaDir,
      importDir: mediaDir,
      webHost: "127.0.0.1",
      webPort: 4317,
      allowedHosts: ["codex.example"],
      logLevel: "silent",
    };
    const proxied = createWebApp({
      db: suite.handle.db,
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
      databaseUrl: suite.connectionString,
      mediaDir,
      importDir: mediaDir,
      webHost: "127.0.0.1",
      webPort: 4317,
      logLevel: "silent",
    };
    const local = createWebApp({
      db: suite.handle.db,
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
      db: suite.handle.db,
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
});
