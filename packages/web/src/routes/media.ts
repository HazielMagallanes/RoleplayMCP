import { isUuid, getMediaFile } from "@roleplay/core";
import { apiError } from "../http/errors.js";
import { etagMatches } from "../http/security.js";
import type { App, WebAppOptions } from "../types.js";

export function registerMediaRoutes(app: App, options: WebAppOptions): void {
  const { db, config, mediaStore } = options;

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
}
