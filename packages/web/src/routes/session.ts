import { createRoute, z } from "@hono/zod-openapi";
import { sql } from "drizzle-orm";
import { deleteCookie, setCookie } from "hono/cookie";
import { apiError, errorJson, json } from "../http/errors.js";
import { TokenFailureLimiter } from "../http/auth-limit.js";
import { clientAddress, isAllowedOrigin, safeEqual, verifyToken } from "../http/security.js";
import type { App, WebAppOptions } from "../types.js";

export function registerSessionRoutes(app: App, options: WebAppOptions): void {
  const { db, config } = options;
  const authFailures = options.authFailureLimiter ?? new TokenFailureLimiter();

  app.get("/api/session", (c) => {
    c.header("cache-control", "no-store");
    const token = verifyToken(c, config, authFailures);
    if (!token.ok && token.limited) {
      c.header("retry-after", String(token.retryAfterSeconds));
      return apiError(c, 429, "RATE_LIMITED", "Too many invalid token attempts; retry shortly.");
    }
    return c.json({
      tokenRequired: Boolean(config.apiToken),
      authenticated: token.ok,
    });
  });

  app.post("/api/session", async (c) => {
    if (!isAllowedOrigin(c, config)) {
      return apiError(c, 403, "FORBIDDEN", "Cross-origin session requests are not allowed.");
    }
    let body: unknown;
    try {
      body = await c.req.json();
    } catch {
      return apiError(c, 400, "BAD_REQUEST", "A JSON body is required.");
    }
    if (!config.apiToken) return c.json({ ok: true as const });
    const parsed = z.object({ token: z.string().trim().min(1).max(1_024) }).safeParse(body);
    if (!parsed.success) {
      return apiError(c, 400, "BAD_REQUEST", "A JSON body with a token is required.");
    }
    if (!safeEqual(parsed.data.token, config.apiToken)) {
      const failure = authFailures.recordFailure(clientAddress(c, config));
      if (failure.limited) {
        c.header("retry-after", String(failure.retryAfterSeconds));
        return apiError(c, 429, "RATE_LIMITED", "Too many invalid token attempts; retry shortly.");
      }
      return apiError(c, 401, "UNAUTHORIZED", "Invalid token.");
    }
    authFailures.reset(clientAddress(c, config));
    setCookie(c, "roleplay_session", config.apiToken, {
      httpOnly: true,
      sameSite: "Strict",
      path: "/",
      maxAge: 60 * 60 * 24 * 30,
      secure:
        c.req.url.startsWith("https://") ||
        c.req.header("x-forwarded-proto")?.split(",")[0]?.trim().toLowerCase() === "https",
    });
    return c.json({ ok: true as const });
  });

  app.delete("/api/session", (c) => {
    if (!isAllowedOrigin(c, config)) {
      return apiError(c, 403, "FORBIDDEN", "Cross-origin session requests are not allowed.");
    }
    deleteCookie(c, "roleplay_session", { path: "/" });
    return c.json({ ok: true as const });
  });

  const healthRoute = createRoute({
    method: "get",
    path: "/api/health",
    tags: ["system"],
    security: [],
    responses: {
      200: json(z.object({ ok: z.literal(true), database: z.literal("ok") })),
      429: errorJson("Rate limited"),
      500: json(z.object({ ok: z.literal(false) })),
    },
  });
  app.openapi(healthRoute, async (c) => {
    try {
      await db.execute(sql`select 1`);
      return c.json({ ok: true as const, database: "ok" as const }, 200);
    } catch {
      return c.json({ ok: false as const }, 500);
    }
  });
}
