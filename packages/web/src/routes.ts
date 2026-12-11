import { createRoute, z } from "@hono/zod-openapi";
import { Scalar } from "@scalar/hono-api-reference";
import { sql } from "drizzle-orm";
import {
  campaignDetailSchema,
  campaignOverviewSchema,
  campaignShellSchema,
  campaignSummarySchema,
  characterDetailSchema,
  characterPageSchema,
  eventSchema,
  eventPageSchema,
  factionDetailSchema,
  factionPageSchema,
  MAX_SEARCH_QUERY_LENGTH,
  imageEntityTypeSchema,
  imageInfoSchema,
  itemPageSchema,
  paletteSchema,
  skillPageSchema,
  worldSectionSchema,
} from "@roleplay/contracts";
import { createRoleplayServer } from "@roleplay/mcp";
import {
  getCampaignOverview,
  getCampaignShell,
  getCharacterById,
  getFactionById,
  getFactionEvents,
  getMediaFile,
  isUuid,
  listCampaigns,
  listCharacters,
  listEvents,
  listFactionPage,
  listItemPage,
  listSkillPage,
  listWorldSections,
  removeEntityImage,
  resolveCampaign,
  setCampaignTheme,
  updateCampaign,
  uploadEntityImage,
} from "@roleplay/core";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { deleteCookie, setCookie } from "hono/cookie";
import { apiError, errorJson, json } from "./http/errors.js";
import { checkToken, etagMatches, isAllowedOrigin, safeEqual } from "./http/security.js";
import { PUBLIC_API_PATHS } from "./public-paths.js";
import type { App, WebAppOptions } from "./types.js";

export function registerRoutes(app: App, options: WebAppOptions): void {
  const { db, config, mediaStore, logger } = options;
  app.get("/api/session", (c) => {
    c.header("cache-control", "no-store");
    return c.json({
      tokenRequired: Boolean(config.apiToken),
      authenticated: !config.apiToken || checkToken(c, config),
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
    const parsed = z.object({ token: z.string().min(1) }).safeParse(body);
    if (!parsed.success) {
      return apiError(c, 400, "BAD_REQUEST", "A JSON body with a token is required.");
    }
    if (!safeEqual(parsed.data.token, config.apiToken)) {
      return apiError(c, 401, "UNAUTHORIZED", "Invalid token.");
    }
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

  const campaignsRoute = createRoute({
    method: "get",
    path: "/api/campaigns",
    tags: ["campaigns"],
    responses: {
      200: json(
        z.object({
          campaigns: z.array(campaignSummarySchema),
          truncated: z.array(z.string()).optional(),
        }),
      ),
    },
  });
  app.openapi(campaignsRoute, async (c) => {
    const truncated: string[] = [];
    const campaigns = await listCampaigns(db, truncated);
    return c.json({ campaigns, ...(truncated.length > 0 ? { truncated } : {}) }, 200);
  });

  const overviewRoute = createRoute({
    method: "get",
    path: "/api/campaigns/{campaign}",
    tags: ["campaigns"],
    request: {
      params: z.object({ campaign: z.string() }),
    },
    responses: {
      200: json(campaignOverviewSchema),
    },
  });
  app.openapi(overviewRoute, async (c) => {
    const { campaign } = c.req.valid("param");
    const overview = await getCampaignOverview(db, campaign, config.defaultCampaign);
    return c.json(overview, 200);
  });

  const metaRoute = createRoute({
    method: "get",
    path: "/api/campaigns/{campaign}/meta",
    tags: ["campaigns"],
    request: {
      params: z.object({ campaign: z.string() }),
    },
    responses: {
      200: json(campaignShellSchema),
    },
  });
  app.openapi(metaRoute, async (c) => {
    const { campaign } = c.req.valid("param");
    const shell = await getCampaignShell(db, campaign, config.defaultCampaign);
    return c.json(shell, 200);
  });

  const charactersRoute = createRoute({
    method: "get",
    path: "/api/campaigns/{campaign}/characters",
    tags: ["characters"],
    request: {
      params: z.object({ campaign: z.string() }),
      query: z.object({
        role: z.enum(["pc", "npc"]).optional(),
        status: z.string().optional(),
        q: z.string().max(MAX_SEARCH_QUERY_LENGTH).optional(),
        limit: z.coerce.number().int().min(1).max(200).optional(),
        cursor: z.string().max(512).optional(),
      }),
    },
    responses: {
      200: json(characterPageSchema),
    },
  });
  app.openapi(charactersRoute, async (c) => {
    const { campaign } = c.req.valid("param");
    const query = c.req.valid("query");
    const page = await listCharacters(
      db,
      {
        campaign,
        ...(query.role ? { role: query.role } : {}),
        ...(query.status ? { status: query.status } : {}),
        ...(query.q ? { q: query.q } : {}),
        ...(query.limit !== undefined ? { limit: query.limit } : {}),
        ...(query.cursor ? { cursor: query.cursor } : {}),
      },
      config.defaultCampaign,
    );
    return c.json(page, 200);
  });

  const characterRoute = createRoute({
    method: "get",
    path: "/api/campaigns/{campaign}/characters/{character}",
    tags: ["characters"],
    request: {
      params: z.object({ campaign: z.string(), character: z.string() }),
    },
    responses: {
      200: json(z.object({ character: characterDetailSchema })),
    },
  });
  app.openapi(characterRoute, async (c) => {
    const { campaign, character } = c.req.valid("param");
    const resolved = await resolveCampaign(db, campaign, config.defaultCampaign);
    const detail = await getCharacterById(db, resolved.id, character);
    return c.json({ character: detail }, 200);
  });

  const itemsRoute = createRoute({
    method: "get",
    path: "/api/campaigns/{campaign}/items",
    tags: ["items"],
    request: {
      params: z.object({ campaign: z.string() }),
      query: z.object({
        q: z.string().max(MAX_SEARCH_QUERY_LENGTH).optional(),
        type: z.string().optional(),
        rarity: z.string().optional(),
        limit: z.coerce.number().int().min(1).max(200).optional(),
        cursor: z.string().max(512).optional(),
      }),
    },
    responses: {
      200: json(itemPageSchema),
    },
  });
  app.openapi(itemsRoute, async (c) => {
    const { campaign } = c.req.valid("param");
    const query = c.req.valid("query");
    const page = await listItemPage(db, { campaign, ...query }, config.defaultCampaign);
    return c.json(page, 200);
  });

  const skillsRoute = createRoute({
    method: "get",
    path: "/api/campaigns/{campaign}/skills",
    tags: ["skills"],
    request: {
      params: z.object({ campaign: z.string() }),
      query: z.object({
        limit: z.coerce.number().int().min(1).max(200).optional(),
        cursor: z.string().max(512).optional(),
      }),
    },
    responses: {
      200: json(skillPageSchema),
    },
  });
  app.openapi(skillsRoute, async (c) => {
    const { campaign } = c.req.valid("param");
    const { limit, cursor } = c.req.valid("query");
    const page = await listSkillPage(db, campaign, config.defaultCampaign, limit ?? 50, cursor);
    return c.json(page, 200);
  });

  const factionsRoute = createRoute({
    method: "get",
    path: "/api/campaigns/{campaign}/factions",
    tags: ["factions"],
    request: {
      params: z.object({ campaign: z.string() }),
      query: z.object({
        q: z.string().max(MAX_SEARCH_QUERY_LENGTH).optional(),
        status: z.string().optional(),
        limit: z.coerce.number().int().min(1).max(200).optional(),
        cursor: z.string().max(512).optional(),
      }),
    },
    responses: {
      200: json(factionPageSchema),
    },
  });
  app.openapi(factionsRoute, async (c) => {
    const { campaign } = c.req.valid("param");
    const query = c.req.valid("query");
    const page = await listFactionPage(db, { campaign, ...query }, config.defaultCampaign);
    return c.json(page, 200);
  });

  const factionRoute = createRoute({
    method: "get",
    path: "/api/campaigns/{campaign}/factions/{faction}",
    tags: ["factions"],
    request: {
      params: z.object({ campaign: z.string(), faction: z.string() }),
    },
    responses: {
      200: json(z.object({ faction: factionDetailSchema, events: z.array(eventSchema) })),
    },
  });
  app.openapi(factionRoute, async (c) => {
    const { campaign, faction } = c.req.valid("param");
    const resolved = await resolveCampaign(db, campaign, config.defaultCampaign);
    const detail = await getFactionById(db, resolved.id, faction);
    const events = await getFactionEvents(db, resolved.id, detail.id, 15);
    return c.json({ faction: detail, events }, 200);
  });

  const eventsRoute = createRoute({
    method: "get",
    path: "/api/campaigns/{campaign}/events",
    tags: ["events"],
    request: {
      params: z.object({ campaign: z.string() }),
      query: z.object({
        character: z.string().optional(),
        faction: z.string().optional(),
        kind: z.enum(["turn", "scene", "milestone", "session"]).optional(),
        q: z.string().max(MAX_SEARCH_QUERY_LENGTH).optional(),
        includeTurns: z
          .enum(["true", "false"])
          .optional()
          .transform((value) => (value === undefined ? undefined : value === "true")),
        limit: z.coerce.number().int().min(1).max(200).optional(),
        cursor: z.string().max(512).optional(),
      }),
    },
    responses: {
      200: json(eventPageSchema),
    },
  });
  app.openapi(eventsRoute, async (c) => {
    const { campaign } = c.req.valid("param");
    const query = c.req.valid("query");
    const page = await listEvents(
      db,
      {
        campaign,
        ...(query.character ? { character: query.character } : {}),
        ...(query.faction ? { faction: query.faction } : {}),
        ...(query.kind ? { kind: query.kind } : {}),
        ...(query.q ? { q: query.q } : {}),
        ...(query.includeTurns !== undefined ? { includeTurns: query.includeTurns } : {}),
        ...(query.limit !== undefined ? { limit: query.limit } : {}),
        ...(query.cursor ? { cursor: query.cursor } : {}),
      },
      config.defaultCampaign,
    );
    return c.json(page, 200);
  });

  const worldRoute = createRoute({
    method: "get",
    path: "/api/campaigns/{campaign}/world",
    tags: ["world"],
    request: {
      params: z.object({ campaign: z.string() }),
    },
    responses: {
      200: json(
        z.object({
          sections: z.array(worldSectionSchema),
          truncated: z.array(z.string()).optional(),
        }),
      ),
    },
  });
  app.openapi(worldRoute, async (c) => {
    const { campaign } = c.req.valid("param");
    const truncated: string[] = [];
    const sections = await listWorldSections(db, campaign, config.defaultCampaign, 200, truncated);
    return c.json({ sections, ...(truncated.length > 0 ? { truncated } : {}) }, 200);
  });

  const themeRoute = createRoute({
    method: "patch",
    path: "/api/campaigns/{campaign}/theme",
    tags: ["campaigns"],
    request: {
      params: z.object({ campaign: z.string() }),
      body: {
        content: {
          "application/json": { schema: z.object({ theme: paletteSchema.partial() }) },
        },
      },
    },
    responses: {
      200: json(z.object({ campaign: campaignDetailSchema })),
    },
  });
  app.openapi(themeRoute, async (c) => {
    const { campaign } = c.req.valid("param");
    const { theme } = c.req.valid("json");
    const updated = await setCampaignTheme(db, { campaign, theme }, config.defaultCampaign);
    return c.json({ campaign: updated }, 200);
  });

  const settingsRoute = createRoute({
    method: "patch",
    path: "/api/campaigns/{campaign}/settings",
    tags: ["campaigns"],
    request: {
      params: z.object({ campaign: z.string() }),
      body: {
        content: {
          "application/json": {
            schema: z.object({ autoImagesEnabled: z.boolean() }),
          },
        },
      },
    },
    responses: {
      200: json(z.object({ campaign: campaignDetailSchema })),
    },
  });
  app.openapi(settingsRoute, async (c) => {
    const { campaign } = c.req.valid("param");
    const body = c.req.valid("json");
    const updated = await updateCampaign(
      db,
      { campaign, autoImagesEnabled: body.autoImagesEnabled },
      config.defaultCampaign,
    );
    return c.json({ campaign: updated }, 200);
  });

  app.post("/api/images", async (c) => {
    let body: Record<string, string | File>;
    try {
      body = await c.req.parseBody();
    } catch {
      return apiError(c, 400, "BAD_REQUEST", "Invalid multipart body.");
    }
    const file = body.file;
    if (!(file instanceof File)) {
      return apiError(c, 400, "BAD_REQUEST", "A multipart file named 'file' is required.");
    }
    const parsedType = imageEntityTypeSchema.safeParse(body.entityType);
    if (!parsedType.success) {
      return apiError(c, 400, "BAD_REQUEST", "Unknown image entity type.");
    }
    const entity = typeof body.entity === "string" ? body.entity : "";
    const campaign =
      typeof body.campaign === "string" ? body.campaign : (config.defaultCampaign ?? "");
    if (!entity) {
      return apiError(c, 400, "BAD_REQUEST", "Entity is required.");
    }
    if (!campaign) {
      return apiError(c, 400, "BAD_REQUEST", "Campaign is required.");
    }
    const buffer = Buffer.from(await file.arrayBuffer());
    const image = await uploadEntityImage(
      db,
      { mediaStore, importDir: config.importDir },
      { campaign, entityType: parsedType.data, entity, buffer },
      config.defaultCampaign,
    );
    return c.json({ image }, 201);
  });

  app.delete("/api/campaigns/:campaign/images/:entityType/:entity", async (c) => {
    const campaign = c.req.param("campaign");
    const parsedType = imageEntityTypeSchema.safeParse(c.req.param("entityType"));
    if (!parsedType.success) {
      return apiError(c, 400, "BAD_REQUEST", "Unknown image entity type.");
    }
    const entity = c.req.param("entity");
    await removeEntityImage(
      db,
      { mediaStore, importDir: config.importDir },
      { campaign, entityType: parsedType.data, entity },
      config.defaultCampaign,
      true,
    );
    return c.json({ ok: true });
  });

  app.get("/media/:mediaId/:variant", async (c) => {
    const mediaId = c.req.param("mediaId");
    const variant = c.req.param("variant");
    if (!isUuid(mediaId) || !["full", "card", "thumb"].includes(variant)) {
      return apiError(c, 404, "NOT_FOUND", "Image not found.");
    }
    const result = await getMediaFile(db, mediaStore, mediaId, variant);
    if (!result) {
      return apiError(c, 404, "NOT_FOUND", "Image not found.");
    }
    const etag = result.etag;
    const validators = {
      "cache-control": config.apiToken
        ? "private, max-age=31536000, immutable"
        : "public, max-age=31536000, immutable",
      vary: "authorization, cookie",
      etag,
      "x-content-type-options": "nosniff",
    };
    if (etagMatches(c.req.header("if-none-match"), etag)) return c.body(null, 304, validators);
    return c.body(new Uint8Array(result.data), 200, {
      ...validators,
      "content-type": result.contentType,
      "content-disposition": "inline",
    });
  });

  // Streamable HTTP MCP, stateless. Stateless transports are single-request;
  // create a fresh server/transport pair per POST as the SDK requires.
  app.post("/mcp", async (c) => {
    const server = createRoleplayServer({ db, config, mediaStore, logger });
    const transport = new WebStandardStreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
      maxRequestBodySize: 8 * 1024 * 1024,
    });
    try {
      await server.connect(transport);
      return await transport.handleRequest(c.req.raw);
    } catch (error) {
      logger.error({ err: error }, "http mcp request failed");
      return c.json(
        {
          jsonrpc: "2.0",
          error: { code: -32603, message: "Internal server error" },
          id: null,
        },
        500,
      );
    } finally {
      await transport.close().catch(() => undefined);
      await server.close().catch(() => undefined);
    }
  });
  app.on(["GET", "DELETE"], "/mcp", (c) =>
    c.json(
      {
        jsonrpc: "2.0",
        error: { code: -32000, message: "Method not allowed in stateless mode." },
        id: null,
      },
      405,
    ),
  );

  // OpenAPI document and docs UI.
  // Documentation-only registrations for routes whose handlers are mounted
  // above with Hono primitives (multipart/binary bodies).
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
      responses: { 200: json(z.object({ ok: z.literal(true) }), "Session cleared") },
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
        version: "0.1.0",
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
      Record<string, { responses?: Record<string, unknown> }>
    >;
    const publicPaths = PUBLIC_API_PATHS;
    for (const [path, pathItem] of Object.entries(paths)) {
      for (const [method, operation] of Object.entries(pathItem)) {
        if (!operation?.responses) continue;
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
  app.get("/api/docs", Scalar({ url: "/api/openapi.json" }));
}
