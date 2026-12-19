import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { openSuiteDatabase, type SuiteDatabase } from "../support/database.js";
import { createSuiteApp, type SuiteApp } from "../support/web-app.js";

const API_TOKEN = "burst-test-token-0123456789abcdef";
const FAILED_ATTEMPT_BUDGET = 10;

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

describe("concurrent authentication failures", () => {
  it("never grants more than the shared failure budget to a simultaneous burst", async () => {
    const responses = await Promise.all(
      Array.from({ length: 30 }, async (_, index) =>
        web.app.request("/api/campaigns", {
          headers: { authorization: `Bearer wrong-token-${index}` },
        }),
      ),
    );
    const statuses = responses.map((response) => response.status);
    expect(statuses.filter((status) => status === 401)).toHaveLength(FAILED_ATTEMPT_BUDGET);
    expect(statuses.filter((status) => status === 429)).toHaveLength(30 - FAILED_ATTEMPT_BUDGET);
    for (const response of responses.filter((item) => item.status === 429)) {
      expect(Number(response.headers.get("retry-after"))).toBeGreaterThan(0);
    }
  });

  it("lets a valid token through and resets the budget after the burst", async () => {
    const correct = await web.app.request("/api/campaigns", {
      headers: { authorization: `Bearer ${API_TOKEN}` },
    });
    expect(correct.status).toBe(200);

    const nextFailure = await web.app.request("/api/campaigns", {
      headers: { authorization: "Bearer wrong-again" },
    });
    expect(nextFailure.status).toBe(401);
  });
});
