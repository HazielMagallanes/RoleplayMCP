import { OpenAPIHono } from "@hono/zod-openapi";
import { isAppError, isDatabaseBusy } from "@roleplay/core";
import { bodyLimit } from "hono/body-limit";
import { compress } from "hono/compress";
import { secureHeaders } from "hono/secure-headers";
import { serveStatic } from "@hono/node-server/serve-static";
import { HTTPException } from "hono/http-exception";
import { routePath } from "hono/route";
import { fileURLToPath } from "node:url";
import { existsSync } from "node:fs";
import { randomBytes, randomUUID } from "node:crypto";
import type { Context, MiddlewareHandler } from "hono";
import { ZodError } from "zod";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import { apiError, validationMessage } from "./http/errors.js";
import { requestRoutePath } from "./http/route-path.js";
import { TokenFailureLimiter } from "./http/auth-limit.js";
import { RateLimiter } from "./http/rate-limit.js";
import {
  clientAddress,
  isAllowedHost,
  isAllowedOrigin,
  isTauriOrigin,
  verifyToken,
} from "./http/security.js";
import { PUBLIC_API_PATHS } from "./public-paths.js";
import { registerRoutes } from "./routes.js";
import { registerChatRoute } from "./routes/chat.js";
import type { AppVariables, WebAppOptions } from "./types.js";

export type { WebAppOptions } from "./types.js";

export function createWebApp(options: WebAppOptions) {
  const { config, logger } = options;
  const desktop = options.desktop === true;
  const serveUi = options.serveUi !== false;
  const app = new OpenAPIHono<{ Variables: AppVariables }>({
    defaultHook: (result, c) => {
      if (!result.success) {
        return c.json(
          {
            error: {
              code: "BAD_REQUEST",
              message: validationMessage(result.error),
              requestId: c.get("requestId"),
            },
          },
          400,
        );
      }
    },
  });
  // The docs page needs a nonce for Scalar's inline bootstrap. Register this
  // wrapper before secureHeaders so its post-next header wins.
  app.use("/api/docs", async (c, next) => {
    const nonce = randomBytes(16).toString("base64");
    c.set("docsNonce", nonce);
    await next();
    c.header(
      "content-security-policy",
      [
        "default-src 'self'",
        "base-uri 'self'",
        `script-src 'self' 'nonce-${nonce}'`,
        "style-src 'self' 'unsafe-inline'",
        "img-src 'self' data:",
        "font-src 'self' data:",
        "connect-src 'self'",
        "form-action 'self'",
        "frame-ancestors 'none'",
        "object-src 'none'",
      ].join("; "),
    );
    c.header("cache-control", "no-store");
  });

  app.use("*", compress());
  if (desktop) {
    // Register before secureHeaders so this post-next override runs last. The
    // embedded Tauri UI runs on tauri://localhost (or tauri.localhost) and loads
    // media from the loopback sidecar, so only desktop mode relaxes CORP.
    app.use("/media/*", async (c, next) => {
      await next();
      c.header("cross-origin-resource-policy", "cross-origin");
    });
  }
  app.use(
    "*",
    secureHeaders({
      contentSecurityPolicy: {
        defaultSrc: ["'self'"],
        baseUri: ["'self'"],
        connectSrc: ["'self'"],
        fontSrc: ["'self'", "data:"],
        formAction: ["'self'"],
        frameAncestors: ["'none'"],
        imgSrc: ["'self'", "data:"],
        objectSrc: ["'none'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        workerSrc: ["'self'", "blob:"],
      },
    }),
  );

  app.use("*", async (c, next) => {
    const startedAt = Date.now();
    const requestId = randomUUID();
    c.set("requestId", requestId);
    c.header("x-request-id", requestId);
    await next();
    const fields = {
      requestId,
      method: c.req.method,
      path: requestRoutePath(c),
      status: c.res.status,
      durationMs: Date.now() - startedAt,
    };
    if (c.req.path === "/api/health") logger.debug(fields, "http request");
    else logger.info(fields, "http request");
  });

  app.use("/api/*", async (c, next) => {
    await next();
    if (!c.res.headers.has("cache-control")) c.header("cache-control", "no-store");
  });

  app.use("/assets/*", async (c, next) => {
    await next();
    // Only real static files may be immutable. The SPA fallback must never
    // turn a missing asset into a year-cached HTML response.
    const contentType = c.res.headers.get("content-type") ?? "";
    if (c.res.status === 200 && !contentType.startsWith("text/html")) {
      c.header("cache-control", "public, max-age=31536000, immutable");
    }
  });

  app.use("*", async (c, next) => {
    if (!isAllowedHost(c.req.header("host"), config)) {
      logger.warn(
        { requestId: c.get("requestId"), host: c.req.header("host") ?? null },
        "host header rejected",
      );
      return apiError(c, 403, "FORBIDDEN", "Host header is not allowed.");
    }
    await next();
  });

  if (desktop) {
    app.use("*", async (c, next) => {
      const origin = c.req.header("origin");
      const allowed = origin !== undefined && isTauriOrigin(origin);
      if (allowed) {
        c.header("access-control-allow-origin", origin);
        c.header("vary", "Origin");
      }
      if (c.req.method === "OPTIONS" && allowed) {
        c.header("access-control-allow-methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS");
        c.header("access-control-allow-headers", "content-type, authorization");
        c.header("access-control-max-age", "600");
        return c.body(null, 204);
      }
      await next();
    });
  }

  const rateLimiter = new RateLimiter();
  const authFailures = options.authFailureLimiter ?? new TokenFailureLimiter();
  const allowRequest = (c: Context, bucket: string, limit: number, windowMs: number): boolean => {
    const client = clientAddress(c, config);
    return rateLimiter.allow(`${bucket}:${client}`, limit, windowMs);
  };
  const rateLimited = (c: Context, retryAfterSeconds: number) => {
    c.header("retry-after", String(retryAfterSeconds));
    return apiError(c, 429, "RATE_LIMITED", "Too many requests; retry shortly.");
  };
  const tokenRejected = (c: Context, result: { limited: boolean; retryAfterSeconds: number }) => {
    if (result.limited) {
      c.header("retry-after", String(result.retryAfterSeconds));
      return apiError(c, 429, "RATE_LIMITED", "Too many invalid token attempts; retry shortly.");
    }
    return apiError(c, 401, "UNAUTHORIZED", "Invalid token.");
  };

  app.use("/api/session", async (c, next) => {
    // Only unlock attempts are brute-force sensitive; page loads also read the
    // session state and must not be throttled as if they were login attempts.
    if (c.req.method === "POST" && !allowRequest(c, "session", 10, 60_000)) {
      return rateLimited(c, 60);
    }
    await next();
  });
  app.use("/api/images", async (c, next) => {
    if (!allowRequest(c, "images", 12, 60_000)) return rateLimited(c, 60);
    await next();
  });
  app.use("/mcp", async (c, next) => {
    if (!allowRequest(c, "mcp", 120, 60_000)) return rateLimited(c, 60);
    await next();
  });
  app.use("/api/*", async (c, next) => {
    if (!allowRequest(c, "api", 300, 60_000)) return rateLimited(c, 60);
    await next();
  });
  app.use("/media/*", async (c, next) => {
    if (!allowRequest(c, "media", 600, 60_000)) return rateLimited(c, 60);
    await next();
  });

  app.use("/api/images", bodyLimit({ maxSize: 25 * 1024 * 1024 }));
  const jsonBodyLimit = bodyLimit({ maxSize: 2 * 1024 * 1024 });
  app.use("/api/campaigns", jsonBodyLimit);
  app.use("/api/campaigns/*", jsonBodyLimit);
  app.use("/api/session", jsonBodyLimit);

  app.use("/mcp", async (c, next) => {
    if (!isAllowedOrigin(c, config, desktop)) {
      return apiError(c, 403, "FORBIDDEN", "Cross-origin mutations are not allowed.");
    }
    const token = verifyToken(c, config, authFailures);
    if (!token.ok) return tokenRejected(c, token);
    await next();
  });

  const mutationGuard: MiddlewareHandler<{ Variables: AppVariables }> = async (c, next) => {
    if (c.req.path === "/api/session") {
      await next();
      return;
    }
    if (["POST", "PUT", "PATCH", "DELETE"].includes(c.req.method)) {
      if (!isAllowedOrigin(c, config, desktop)) {
        return apiError(c, 403, "FORBIDDEN", "Cross-origin mutations are not allowed.");
      }
      const token = verifyToken(c, config, authFailures);
      if (!token.ok) return tokenRejected(c, token);
    }
    await next();
  };
  app.use("/api/*", mutationGuard);

  const publicApiPaths = PUBLIC_API_PATHS;
  const readGuard: MiddlewareHandler<{ Variables: AppVariables }> = async (c, next) => {
    if (!config.apiToken) {
      await next();
      return;
    }
    if (publicApiPaths.has(c.req.path)) {
      await next();
      return;
    }
    const token = verifyToken(c, config, authFailures);
    if (!token.ok) return tokenRejected(c, token);
    await next();
  };
  app.use("/api/*", readGuard);
  app.use("/media/*", readGuard);

  app.onError((error, c) => {
    const requestId = c.get("requestId");
    if (error instanceof HTTPException) {
      if (error.status >= 500) {
        logger.error({ requestId, err: error, path: routePath(c) }, "http exception");
      }
      const status = error.status;
      const code =
        status === 413
          ? "PAYLOAD_TOO_LARGE"
          : status === 415
            ? "UNSUPPORTED_MEDIA_TYPE"
            : status === 401
              ? "UNAUTHORIZED"
              : status === 403
                ? "FORBIDDEN"
                : status === 404
                  ? "NOT_FOUND"
                  : status === 405
                    ? "METHOD_NOT_ALLOWED"
                    : status === 409
                      ? "CONFLICT"
                      : status >= 500
                        ? "INTERNAL"
                        : "BAD_REQUEST";
      const message =
        status === 413
          ? "Request body is too large."
          : status === 415
            ? "Unsupported media type."
            : status >= 500
              ? "The server failed unexpectedly."
              : error.message || `Request failed with HTTP ${status}.`;
      return c.json({ error: { code, message, requestId } }, status);
    }
    if (error instanceof ZodError) {
      logger.warn({ requestId, issues: error.issues.length }, "http validation failed");
      return apiError(c, 400, "BAD_REQUEST", validationMessage(error));
    }
    if (isDatabaseBusy(error)) {
      logger.warn({ requestId, path: routePath(c) }, "database busy");
      return apiError(c, 503, "SERVICE_UNAVAILABLE", "The database is busy; retry shortly.");
    }
    if (isAppError(error)) {
      return c.json(
        {
          error: {
            code: error.code,
            message: error.message,
            requestId,
            ...(error.candidates ? { candidates: error.candidates } : {}),
          },
        },
        error.status as ContentfulStatusCode,
      );
    }
    logger.error({ requestId, err: error, path: routePath(c) }, "unhandled http error");
    return c.json(
      {
        error: {
          code: "INTERNAL",
          message: "The server failed unexpectedly.",
          requestId,
        },
      },
      500,
    );
  });

  registerRoutes(app, { ...options, authFailureLimiter: authFailures });
  registerChatRoute(app, { ...options, authFailureLimiter: authFailures });

  // Built SPA. In development Vite proxies /api and /media to this server.
  // Serve index.html with no-cache; only hashed /assets files are immutable.
  app.use("/*", async (c, next) => {
    await next();
    const contentType = c.res.headers.get("content-type") ?? "";
    if (contentType.startsWith("text/html") && !c.res.headers.has("cache-control")) {
      c.header("cache-control", "no-cache");
    }
  });
  if (serveUi) {
    const uiDir = options.uiDir ?? fileURLToPath(new URL("../../ui/dist", import.meta.url));
    if (existsSync(uiDir)) {
      app.use("/*", serveStatic({ root: uiDir }));
      // Missing assets are 404s, not SPA HTML (which would be cached forever).
      app.get("/assets", (c) => c.notFound());
      app.get("/assets/*", (c) => c.notFound());
      const indexHandler = serveStatic({ root: uiDir, path: "index.html" });
      app.get("*", async (c, next) => {
        const path = c.req.path;
        if (
          path === "/api" ||
          path.startsWith("/api/") ||
          path === "/media" ||
          path.startsWith("/media/") ||
          path === "/assets" ||
          path.startsWith("/assets/")
        ) {
          return c.notFound();
        }
        c.header("cache-control", "no-cache");
        return indexHandler(c, next);
      });
    } else {
      app.get("/", (c) =>
        c.text(
          "RoleplayMCP API is running. Build the UI with `pnpm --filter @roleplay/ui build` or run `pnpm dev`.",
        ),
      );
    }
  }

  app.notFound((c) =>
    c.json(
      {
        error: {
          code: "NOT_FOUND",
          message: `No route for ${c.req.method} ${c.req.path}.`,
          requestId: c.get("requestId"),
        },
      },
      404,
    ),
  );

  return { app };
}
