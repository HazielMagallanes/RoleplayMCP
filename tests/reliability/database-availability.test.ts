import { createDatabase } from "@roleplay/core";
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

describe("HTTP behavior when PostgreSQL is unavailable", () => {
  it("reports health failure without exposing connection details", async () => {
    const broken = createDatabase(suite.connectionString, { max: 1 });
    await broken.close();
    const web = await createSuiteApp(broken.db);
    try {
      const response = await web.app.request("/api/health");
      expect(response.status).toBe(500);
      expect(response.headers.get("cache-control")).toBe("no-store");
      const body = (await response.json()) as Record<string, unknown>;
      expect(body).toEqual({ ok: false });
      expect(JSON.stringify(body)).not.toContain("roleplay_test");
    } finally {
      await web.close();
    }
  });

  it("returns a generic API error instead of leaking SQL or credentials", async () => {
    const broken = createDatabase(suite.connectionString, { max: 1 });
    await broken.close();
    const web = await createSuiteApp(broken.db);
    try {
      const response = await web.app.request("/api/campaigns");
      expect(response.status).toBe(500);
      const body = (await response.json()) as {
        error?: { code?: string; message?: string; requestId?: string };
      };
      expect(body.error?.code).toBe("INTERNAL");
      expect(body.error?.message).toBe("The server failed unexpectedly.");
      expect(body.error?.requestId).toBeTruthy();
      const serialized = JSON.stringify(body);
      expect(serialized).not.toContain("select");
      expect(serialized).not.toContain("postgres");
      expect(serialized).not.toContain("roleplay_test");
      expect(response.headers.get("x-request-id")).toBe(body.error?.requestId);
    } finally {
      await web.close();
    }
  });
});
