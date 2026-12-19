import {
  createFaction,
  createItem,
  createSkill,
  recordEvent,
  setWorldSection,
} from "@roleplay/core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { openSuiteDatabase, type SuiteDatabase } from "../../support/database.js";
import { campaignWithPlayerFixture } from "../../support/fixtures.js";
import {
  apiOperations,
  createResponseValidator,
  type OpenApiDocument,
} from "../../support/openapi.js";
import { createSuiteApp, type SuiteApp } from "../../support/web-app.js";

// Documentation plumbing is served by the app but is not part of the published
// API surface. MCP and the static SPA also live outside the OpenAPI document.
const RUNTIME_ONLY_PATHS = new Set(["/api/openapi.json", "/api/docs", "/api/docs/scalar.js"]);
const PUBLIC_OPERATIONS = new Set([
  "GET /api/health",
  "GET /api/session",
  "POST /api/session",
  "DELETE /api/session",
]);

let db: SuiteDatabase;
let web: SuiteApp;
let spec: OpenApiDocument;

beforeAll(async () => {
  db = await openSuiteDatabase();
  web = await createSuiteApp(db.handle.db);
  const response = await web.app.request("/api/openapi.json");
  expect(response.status).toBe(200);
  spec = (await response.json()) as OpenApiDocument;
});

afterAll(async () => {
  await web.close();
  await db.close();
});

function hasStandardErrorEnvelope(schema: Record<string, unknown> | undefined): boolean {
  if (!schema) return false;
  const properties = schema.properties as Record<string, unknown> | undefined;
  const error = properties?.error as
    { required?: string[]; properties?: Record<string, unknown> } | undefined;
  const keys = error?.properties ? Object.keys(error.properties) : [];
  return Boolean(
    error?.required?.includes("code") &&
    error.required.includes("message") &&
    keys.includes("code") &&
    keys.includes("message"),
  );
}

describe("HTTP API contract", () => {
  it("publishes every implemented JSON/media operation and nothing stale", () => {
    const documented = new Set(
      apiOperations(spec).map(({ method, path }) => `${method.toUpperCase()} ${path}`),
    );
    const implemented = new Set<string>();
    for (const route of web.app.routes) {
      const method = route.method.toUpperCase();
      if (!["GET", "POST", "PUT", "PATCH", "DELETE"].includes(method)) continue;
      if (RUNTIME_ONLY_PATHS.has(route.path)) continue;
      if (!route.path.startsWith("/api/") && !route.path.startsWith("/media/")) continue;
      const path = route.path.replace(/:([A-Za-z0-9_]+)/g, "{$1}");
      implemented.add(`${method} ${path}`);
    }

    expect([...documented].sort()).toEqual([...implemented].sort());
  });

  it("uses the standard error envelope for every documented JSON error", () => {
    const failures: string[] = [];
    for (const { method, path, operation } of apiOperations(spec)) {
      if (`${method.toUpperCase()} ${path}` === "GET /api/health") continue;
      for (const [status, response] of Object.entries(operation.responses ?? {})) {
        if (!status.startsWith("4") && !status.startsWith("5")) continue;
        const schema = response.content?.["application/json"]?.schema;
        if (!hasStandardErrorEnvelope(schema)) {
          failures.push(`${method.toUpperCase()} ${path} ${status}`);
        }
      }
    }
    expect(failures).toEqual([]);
  });

  it("documents auth, origin and rate-limit outcomes on every API operation", () => {
    const failures: string[] = [];
    for (const { method, path, operation } of apiOperations(spec)) {
      const label = `${method.toUpperCase()} ${path}`;
      const isApi = path.startsWith("/api/");
      if (PUBLIC_OPERATIONS.has(label)) {
        expect(operation.security, label).toEqual([]);
      } else {
        if (operation.security !== undefined) {
          failures.push(
            `${label}: overrides global security with ${JSON.stringify(operation.security)}`,
          );
        }
        for (const status of ["401", "403", "429"]) {
          if (!operation.responses?.[status]) failures.push(`${label}: missing ${status}`);
        }
      }
      if (isApi) {
        // The global API rate limiter and mutation origin guard run for every
        // method, including public and session operations.
        for (const status of ["429", ...(method === "get" ? [] : ["403"])]) {
          if (!operation.responses?.[status]) failures.push(`${label}: missing ${status}`);
        }
      }
    }
    expect(spec.security).toEqual([{ bearerAuth: [] }, { sessionCookie: [] }]);
    expect(failures).toEqual([]);
  });

  it("keeps real success and error bodies valid against their documented schemas", async () => {
    await db.reset();
    const { campaign, pc } = await campaignWithPlayerFixture(db.handle.db);
    const faction = await createFaction(db.handle.db, {
      campaign: campaign.id,
      name: "Harbor Guild",
    });
    await createItem(db.handle.db, { campaign: campaign.id, name: "Guild token" });
    await createSkill(db.handle.db, { campaign: campaign.id, name: "Shadowstep" });
    await recordEvent(db.handle.db, {
      campaign: campaign.id,
      title: "A favor at the docks",
      summary: "A compact event.",
      participants: [pc.name],
      factions: [faction.name],
    });
    await setWorldSection(db.handle.db, {
      campaign: campaign.id,
      title: "Current situation",
      content: "The docks are flooded.",
    });

    const assertResponse = createResponseValidator(spec);
    const cases: { method: string; path: string; url: string; status: number }[] = [
      { method: "get", path: "/api/campaigns", url: "/api/campaigns", status: 200 },
      {
        method: "get",
        path: "/api/campaigns/{campaign}",
        url: `/api/campaigns/${campaign.slug}`,
        status: 200,
      },
      {
        method: "get",
        path: "/api/campaigns/{campaign}/meta",
        url: `/api/campaigns/${campaign.slug}/meta`,
        status: 200,
      },
      ...["characters", "items", "skills", "factions", "events", "world"].map((resource) => ({
        method: "get",
        path: `/api/campaigns/{campaign}/${resource}`,
        url: `/api/campaigns/${campaign.slug}/${resource}`,
        status: 200,
      })),
      {
        method: "get",
        path: "/api/campaigns/{campaign}/characters/{character}",
        url: `/api/campaigns/${campaign.slug}/characters/${encodeURIComponent(pc.name)}`,
        status: 200,
      },
      {
        method: "get",
        path: "/api/campaigns/{campaign}/factions/{faction}",
        url: `/api/campaigns/${campaign.slug}/factions/${faction.id}`,
        status: 200,
      },
      {
        method: "get",
        path: "/api/campaigns/{campaign}/characters",
        url: `/api/campaigns/${campaign.slug}/characters?limit=999`,
        status: 400,
      },
      {
        method: "get",
        path: "/api/campaigns/{campaign}",
        url: "/api/campaigns/does-not-exist",
        status: 404,
      },
    ];

    for (const testCase of cases) {
      const response = await web.app.request(testCase.url);
      const body: unknown = await response.json();
      expect(response.status, `${testCase.method} ${testCase.url}`).toBe(testCase.status);
      expect(response.headers.get("content-type"), testCase.url).toContain("application/json");
      expect(() =>
        assertResponse(testCase.method, testCase.path, testCase.status, body),
      ).not.toThrow();
    }
  });
});
