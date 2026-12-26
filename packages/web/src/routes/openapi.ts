import { createRoute, z } from "@hono/zod-openapi";
import { imageEntityTypeSchema, imageInfoSchema } from "@roleplay/contracts";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import type { Handler } from "hono";
import { errorJson, json } from "../http/errors.js";
import { PUBLIC_API_PATHS } from "../public-paths.js";
import type { App } from "../types.js";

const require = createRequire(import.meta.url);
let scalarBundle: Buffer | undefined;

function getScalarBundle(): Buffer {
  if (!scalarBundle) {
    const entry = require.resolve("@scalar/api-reference");
    scalarBundle = readFileSync(join(dirname(entry), "browser", "standalone.js"));
  }
  return scalarBundle;
}

export function registerOpenApi(app: App): void {
  // Documentation-only registrations for routes whose handlers are mounted
  // with Hono primitives (multipart/binary bodies).
  app.openAPIRegistry.registerPath(
    createRoute({
      method: "get",
      path: "/api/session",
      tags: ["system"],
      security: [],
      responses: {
        200: json(
          z.object({ tokenRequired: z.boolean(), authenticated: z.boolean() }),
          "Session state",
        ),
        429: errorJson("Rate limited"),
      },
    }),
  );
  app.openAPIRegistry.registerPath(
    createRoute({
      method: "post",
      path: "/api/session",
      tags: ["system"],
      security: [],
      request: {
        body: {
          required: true,
          content: { "application/json": { schema: z.object({ token: z.string() }) } },
        },
      },
      responses: {
        200: json(z.object({ ok: z.literal(true) }), "Session cookie set"),
        400: errorJson("Invalid body"),
        401: errorJson("Invalid token"),
        403: errorJson("Cross-origin request"),
        413: errorJson("Body too large"),
        429: errorJson("Rate limited"),
      },
    }),
  );
  app.openAPIRegistry.registerPath(
    createRoute({
      method: "delete",
      path: "/api/session",
      tags: ["system"],
      security: [],
      responses: {
        200: json(z.object({ ok: z.literal(true) }), "Session cleared"),
        403: errorJson("Cross-origin request"),
        429: errorJson("Rate limited"),
      },
    }),
  );
  app.openAPIRegistry.registerPath(
    createRoute({
      method: "post",
      path: "/api/images",
      tags: ["images"],
      request: {
        body: {
          required: true,
          content: {
            "multipart/form-data": {
              schema: z.object({
                campaign: z.string(),
                entityType: imageEntityTypeSchema,
                entity: z.string(),
                file: z.string().openapi({ type: "string", format: "binary" }),
              }),
            },
          },
        },
      },
      responses: {
        201: json(z.object({ image: imageInfoSchema }), "Image stored"),
        400: errorJson("Invalid image or form"),
        401: errorJson("Authentication required"),
        413: errorJson("Upload too large"),
      },
    }),
  );
  app.openAPIRegistry.registerPath(
    createRoute({
      method: "delete",
      path: "/api/campaigns/{campaign}/images/{entityType}/{entity}",
      tags: ["images"],
      request: {
        params: z.object({
          campaign: z.string(),
          entityType: imageEntityTypeSchema,
          entity: z.string(),
        }),
      },
      responses: {
        200: json(z.object({ ok: z.literal(true) }), "Image removed"),
        404: errorJson("Entity or image not found"),
      },
    }),
  );
  app.openAPIRegistry.registerPath(
    createRoute({
      method: "get",
      path: "/media/{mediaId}/{variant}",
      tags: ["media"],
      request: {
        params: z.object({
          mediaId: z.uuid(),
          variant: z.enum(["full", "card", "thumb"]),
        }),
      },
      responses: {
        200: {
          description: "WebP image variant",
          content: {
            "image/webp": { schema: z.string().openapi({ format: "binary" }) },
          },
        },
        304: { description: "Not modified" },
        404: errorJson("Image not found"),
      },
    }),
  );

  let cachedApiDocument: Record<string, unknown> | undefined;
  app.get("/api/openapi.json", (c) => {
    if (cachedApiDocument) return c.json(cachedApiDocument);
    const document = app.getOpenAPI31Document({
      openapi: "3.1.0",
      info: {
        title: "RoleplayMCP API",
        version: "0.5.0",
        description: "Local campaign codex: read models, image uploads and theme editing.",
      },
    });
    const errorResponse = {
      description: "Standard error envelope",
      content: {
        "application/json": {
          schema: {
            type: "object",
            required: ["error"],
            properties: {
              error: {
                type: "object",
                required: ["code", "message"],
                properties: {
                  code: { type: "string" },
                  message: { type: "string" },
                  requestId: { type: "string" },
                  candidates: {
                    type: "array",
                    items: {
                      type: "object",
                      properties: { id: { type: "string" }, name: { type: "string" } },
                    },
                  },
                },
              },
            },
          },
        },
      },
    };
    const paths = document.paths as Record<
      string,
      Record<string, { responses: Record<string, unknown> }>
    >;
    const publicPaths = PUBLIC_API_PATHS;
    for (const [path, pathItem] of Object.entries(paths)) {
      for (const [method, operation] of Object.entries(pathItem)) {
        const responses: Record<string, unknown> = {
          "400": errorResponse,
          ...operation.responses,
          "404": errorResponse,
          "500": errorResponse,
          "503": errorResponse,
        };
        if (!publicPaths.has(path)) {
          responses["401"] = errorResponse;
          responses["403"] = errorResponse;
          responses["429"] = errorResponse;
        }
        if (["post", "put", "patch", "delete"].includes(method.toLowerCase())) {
          responses["413"] = errorResponse;
          responses["415"] = errorResponse;
        }
        operation.responses = responses;
      }
    }
    cachedApiDocument = {
      ...document,
      components: {
        ...document.components,
        securitySchemes: {
          bearerAuth: { type: "http", scheme: "bearer" },
          sessionCookie: { type: "apiKey", in: "cookie", name: "roleplay_session" },
        },
      },
      security: [{ bearerAuth: [] }, { sessionCookie: [] }],
    };
    return c.json(cachedApiDocument);
  });
  app.get("/api/docs/scalar.js", (c) => {
    const bundle = getScalarBundle();
    c.header("content-type", "text/javascript; charset=utf-8");
    c.header("cache-control", "public, max-age=86400");
    return c.body(new Uint8Array(bundle));
  });

  let docsHandler: Handler | undefined;
  app.get("/api/docs", async (c, next) => {
    if (!docsHandler) {
      const { Scalar } = await import("@scalar/hono-api-reference");
      docsHandler = Scalar((ctx) => ({
        url: "/api/openapi.json",
        cdn: "/api/docs/scalar.js",
        nonce: (ctx.get as unknown as (key: string) => string)("docsNonce"),
      })) as Handler;
    }
    return (await docsHandler(c, next)) as Response | void;
  });
}
