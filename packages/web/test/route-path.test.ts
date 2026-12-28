import { Hono } from "hono";
import { describe, expect, it } from "vitest";
import { requestRoutePath } from "../src/http/route-path.js";

describe("requestRoutePath", () => {
  it("logs the matched handler route after downstream middleware runs", async () => {
    const paths: string[] = [];
    const app = new Hono();

    app.use("*", async (c, next) => {
      await next();
      paths.push(requestRoutePath(c));
    });
    app.get("/api/campaigns/:campaign", (c) => c.json({ ok: true }));
    app.use("/*", async (c, next) => next());
    app.get("*", (c) => c.text("fallback"));

    const response = await app.request("/api/campaigns/harbor");

    expect(response.status).toBe(200);
    expect(paths).toEqual(["/api/campaigns/:campaign"]);
  });

  it("falls back to the current route path when no handler matches", async () => {
    const paths: string[] = [];
    const app = new Hono();

    app.use("*", async (c, next) => {
      await next();
      paths.push(requestRoutePath(c));
    });
    app.get("/known", (c) => c.text("ok"));

    const response = await app.request("/missing");

    expect(response.status).toBe(404);
    expect(paths).toEqual(["/*"]);
  });
});
