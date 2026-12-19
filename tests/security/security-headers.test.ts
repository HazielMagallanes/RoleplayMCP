import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { openSuiteDatabase, type SuiteDatabase } from "../support/database.js";
import { createSuiteApp, type SuiteApp } from "../support/web-app.js";

const API_TOKEN = "suite-security-token-0123456789abcdef";

let suite: SuiteDatabase;
let web: SuiteApp;

beforeAll(async () => {
  suite = await openSuiteDatabase();
  web = await createSuiteApp(suite.handle.db, { config: { apiToken: API_TOKEN } });
});

afterAll(async () => {
  await web.close();
  await suite.close();
});

function expectHardeningHeaders(headers: Headers, label: string): void {
  expect(headers.get("content-security-policy"), label).toContain("default-src 'self'");
  expect(headers.get("content-security-policy"), label).toContain("frame-ancestors 'none'");
  expect(headers.get("content-security-policy"), label).toContain("object-src 'none'");
  expect(headers.get("x-content-type-options"), label).toBe("nosniff");
  expect(headers.get("referrer-policy"), label).toBe("no-referrer");
  expect(headers.get("x-frame-options"), label).toBe("SAMEORIGIN");
  expect(headers.get("cross-origin-opener-policy"), label).toBe("same-origin");
  expect(headers.get("cache-control"), label).toBe("no-store");
}

describe("HTTP response security boundaries", () => {
  it("applies hardening and no-store to successful API responses", async () => {
    const response = await web.app.request("/api/health");
    expect(response.status).toBe(200);
    expectHardeningHeaders(response.headers, "health");
  });

  it("keeps hardening when authentication rejects a request", async () => {
    const response = await web.app.request("/api/campaigns", {
      headers: { authorization: "Bearer definitely-the-wrong-token" },
    });
    expect(response.status).toBe(401);
    expectHardeningHeaders(response.headers, "unauthorized");
    const body = await response.text();
    expect(body).not.toContain(API_TOKEN);
    expect(body).not.toContain("definitely-the-wrong-token");
  });

  it("keeps hardening when origin validation rejects a mutation", async () => {
    const response = await web.app.request("/api/session", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: "https://attacker.invalid",
      },
      body: JSON.stringify({ token: API_TOKEN }),
    });
    expect(response.status).toBe(403);
    expectHardeningHeaders(response.headers, "cross-origin");
    expect(await response.text()).not.toContain(API_TOKEN);
  });
});
