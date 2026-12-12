import { createRoute, z } from "@hono/zod-openapi";
import {
  campaignOverviewSchema,
  campaignShellSchema,
  campaignSummarySchema,
  characterDetailSchema,
  characterPageSchema,
  eventSchema,
  eventPageSchema,
  factionDetailSchema,
  factionPageSchema,
  itemPageSchema,
  MAX_SEARCH_QUERY_LENGTH,
  referenceSchema,
  skillPageSchema,
  worldSectionSchema,
} from "@roleplay/contracts";
import {
  getCampaignOverview,
  getCampaignShell,
  getCharacterById,
  getFactionById,
  getFactionEvents,
  listCampaigns,
  listCharacters,
  listEvents,
  listFactionPage,
  listItemPage,
  listSkillPage,
  listWorldSections,
  resolveCampaign,
} from "@roleplay/core";
import { json } from "../http/errors.js";
import type { App, WebAppOptions } from "../types.js";

export function registerReadRoutes(app: App, options: WebAppOptions): void {
  const { db, config } = options;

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
      params: z.object({ campaign: referenceSchema }),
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
      params: z.object({ campaign: referenceSchema }),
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
      params: z.object({ campaign: referenceSchema }),
      query: z.object({
        role: z.enum(["pc", "npc"]).optional(),
        status: z.string().trim().max(40).optional(),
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
      params: z.object({ campaign: referenceSchema, character: referenceSchema }),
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
      params: z.object({ campaign: referenceSchema }),
      query: z.object({
        q: z.string().max(MAX_SEARCH_QUERY_LENGTH).optional(),
        type: z.string().trim().max(80).optional(),
        rarity: z.string().trim().max(40).optional(),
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
      params: z.object({ campaign: referenceSchema }),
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
      params: z.object({ campaign: referenceSchema }),
      query: z.object({
        q: z.string().max(MAX_SEARCH_QUERY_LENGTH).optional(),
        status: z.string().trim().max(40).optional(),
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
      params: z.object({ campaign: referenceSchema, faction: referenceSchema }),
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
      params: z.object({ campaign: referenceSchema }),
      query: z.object({
        character: referenceSchema.optional(),
        faction: referenceSchema.optional(),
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
      params: z.object({ campaign: referenceSchema }),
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
}
