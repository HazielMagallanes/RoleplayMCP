import type { OpenAPIHono } from "@hono/zod-openapi";
import type { AppConfig, Database, LocalMediaStore, Logger } from "@roleplay/core";

export interface WebAppOptions {
  db: Database;
  config: AppConfig;
  mediaStore: LocalMediaStore;
  logger: Logger;
  /** Override for tests; defaults to packages/ui/dist. */
  uiDir?: string;
}

export interface AppVariables {
  requestId: string;
}

export type App = OpenAPIHono<{ Variables: AppVariables }>;
