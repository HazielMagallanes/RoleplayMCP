import { createRoute, z } from "@hono/zod-openapi";
import {
  campaignDetailSchema,
  campaignSettingsFieldsSchema,
  imageEntityTypeSchema,
  paletteSchema,
  referenceSchema,
} from "@roleplay/contracts";
import {
  removeEntityImage,
  setCampaignTheme,
  updateCampaignSettings,
  uploadEntityImage,
} from "@roleplay/core";
import { apiError, json } from "../http/errors.js";
import type { App, WebAppOptions } from "../types.js";

export function registerWriteRoutes(app: App, options: WebAppOptions): void {
  const { db, config, mediaStore, logger } = options;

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
            schema: campaignSettingsFieldsSchema,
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
    const updated = await updateCampaignSettings(db, { campaign, ...body }, config.defaultCampaign);
    if (body.allowAnyImageHost === true) {
      logger.warn(
        { campaign, setting: "allowAnyImageHost" },
        "image host allowlist disabled for campaign",
      );
    }
    if (body.imageAllowedHosts !== undefined) {
      logger.info(
        { campaign, imageHostCount: body.imageAllowedHosts.length },
        "campaign image host allowlist updated",
      );
    }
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
    const parsedEntity = referenceSchema.safeParse(body.entity);
    if (!parsedEntity.success) {
      return apiError(c, 400, "BAD_REQUEST", "Entity is required.");
    }
    const campaignValue =
      typeof body.campaign === "string" && body.campaign.trim()
        ? body.campaign
        : (config.defaultCampaign ?? "");
    const parsedCampaign = referenceSchema.safeParse(campaignValue);
    if (!parsedCampaign.success) {
      return apiError(c, 400, "BAD_REQUEST", "Campaign is required.");
    }
    const entity = parsedEntity.data;
    const campaign = parsedCampaign.data;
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
    const parsedCampaign = referenceSchema.safeParse(c.req.param("campaign"));
    const parsedEntity = referenceSchema.safeParse(c.req.param("entity"));
    if (!parsedCampaign.success || !parsedEntity.success) {
      return apiError(c, 400, "BAD_REQUEST", "Campaign and entity are required.");
    }
    const parsedType = imageEntityTypeSchema.safeParse(c.req.param("entityType"));
    if (!parsedType.success) {
      return apiError(c, 400, "BAD_REQUEST", "Unknown image entity type.");
    }
    const campaign = parsedCampaign.data;
    const entity = parsedEntity.data;
    await removeEntityImage(
      db,
      { mediaStore, importDir: config.importDir },
      { campaign, entityType: parsedType.data, entity },
      config.defaultCampaign,
      true,
    );
    return c.json({ ok: true });
  });
}
