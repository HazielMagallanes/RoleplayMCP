import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { openSuiteDatabase, type SuiteDatabase } from "../support/database.js";
import { campaignFixture } from "../support/fixtures.js";
import { createSuiteApp, type SuiteApp } from "../support/web-app.js";

// Characterization: this file records the current observable precedence of the
// web middleware stack before it is split during a refactor. It deliberately
// asserts only HTTP outputs. The auth-before-validation cases are intended to
// be promoted to named security requirements; the body-limit-before-auth case
// is incidental and should be removed if the stack is deliberately reordered.
const OWNER = "web middleware extraction";

let suite: SuiteDatabase;
let web: SuiteApp;
let slug: string;

beforeAll(async () => {
  suite = await openSuiteDatabase();
  await suite.reset();
  web = await createSuiteApp(suite.handle.db, {
    config: { apiToken: "characterization-token-0123456789abcdef" },
  });
  const campaign = await campaignFixture(suite.handle.db, { name: "Precedence Crown" });
  slug = campaign.slug;
});

afterAll(async () => {
  await web.close();
  await suite.close();
});

describe(`characterization (${OWNER}): HTTP error precedence`, () => {
  it("rejects an unauthenticated malformed mutation before parsing its body", async () => {
    const response = await web.app.request(`/api/campaigns/${slug}/theme`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: "{",
    });
    expect(response.status).toBe(401);
    const body = (await response.json()) as { error?: { code?: string } };
    expect(body.error?.code).toBe("UNAUTHORIZED");
  });

  it("rejects a disallowed origin before checking the token", async () => {
    const response = await web.app.request(`/api/campaigns/${slug}/theme`, {
      method: "PATCH",
      headers: {
        "content-type": "application/json",
        origin: "https://attacker.invalid",
      },
      body: "{}",
    });
    expect(response.status).toBe(403);
    const body = (await response.json()) as { error?: { code?: string } };
    expect(body.error?.code).toBe("FORBIDDEN");
  });

  it("returns a validation error for malformed JSON once authenticated", async () => {
    const response = await web.app.request(`/api/campaigns/${slug}/theme`, {
      method: "PATCH",
      headers: {
        "content-type": "application/json",
        authorization: "Bearer characterization-token-0123456789abcdef",
      },
      body: "{",
    });
    expect(response.status).toBe(400);
    const body = (await response.json()) as { error?: { code?: string } };
    expect(body.error?.code).toBe("BAD_REQUEST");
  });

  it("applies the body-size guard before authentication", async () => {
    const response = await web.app.request(`/api/campaigns/${slug}/theme`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ padding: "a".repeat(2 * 1024 * 1024 + 32) }),
    });
    expect(response.status).toBe(413);
    const body = (await response.json()) as { error?: { code?: string } };
    expect(body.error?.code).toBe("PAYLOAD_TOO_LARGE");
  });
});
