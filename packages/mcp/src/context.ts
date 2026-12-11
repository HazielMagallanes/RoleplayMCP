import type { AppConfig, Database, LocalMediaStore, Logger } from "@roleplay/core";

export interface ToolContext {
  db: Database;
  config: AppConfig;
  mediaStore: LocalMediaStore;
  logger: Logger;
}
