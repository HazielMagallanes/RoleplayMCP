import type { OpenAPIHono } from "@hono/zod-openapi";
import type { AppConfig, Database, LocalMediaStore, Logger } from "@roleplay/core";
import type { CampaignChatService } from "./chat/service.js";
import type { TokenFailureLimiter } from "./http/auth-limit.js";

export interface WebAppOptions {
  db: Database;
  config: AppConfig;
  mediaStore: LocalMediaStore;
  logger: Logger;
  /** Shared failed-token budget; created by createWebApp when omitted. */
  authFailureLimiter?: TokenFailureLimiter;
  /** Override for tests; defaults to packages/ui/dist. */
  uiDir?: string;
  /** Allow the Tauri desktop origins and CORS preflights. */
  desktop?: boolean;
  /** Serve the built web UI; desktop API sidecars disable this. */
  serveUi?: boolean;
  /** Optional campaign chat backend; registered only when provided. */
  chat?: ChatApi;
}

export type ChatApi = Pick<
  CampaignChatService,
  | "state"
  | "listSessions"
  | "ensureLinked"
  | "linkSession"
  | "send"
  | "interrupt"
  | "replyPermission"
  | "replyForm"
  | "cancelForm"
  | "events"
  | "close"
>;

export type RegisteredWebAppOptions = Omit<WebAppOptions, "authFailureLimiter"> & {
  authFailureLimiter: TokenFailureLimiter;
};

export interface AppVariables {
  requestId: string;
  docsNonce: string;
}

export type App = OpenAPIHono<{ Variables: AppVariables }>;
