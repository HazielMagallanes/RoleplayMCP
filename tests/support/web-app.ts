import {
  LocalMediaStore,
  createLogger,
  type AppConfig,
  type Database,
  type LocalMediaStore as MediaStore,
} from "@roleplay/core";
import { createWebApp } from "@roleplay/web/app";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

export interface SuiteAppOptions {
  config?: Partial<AppConfig>;
  mediaStore?: MediaStore;
  uiDir?: string;
  logger?: ReturnType<typeof createLogger>;
}

export interface SuiteApp {
  app: ReturnType<typeof createWebApp>["app"];
  config: AppConfig;
  mediaDir: string;
  close: () => Promise<void>;
}

/** Build the real Hono app around an isolated media directory. */
export async function createSuiteApp(
  db: Database,
  options: SuiteAppOptions = {},
): Promise<SuiteApp> {
  const mediaDir = await mkdtemp(join(tmpdir(), "roleplay-suite-media-"));
  const config: AppConfig = {
    databaseUrl: "postgres://suite.invalid/roleplay",
    mediaDir,
    importDir: mediaDir,
    webHost: "127.0.0.1",
    webPort: 4317,
    logLevel: "silent",
    ...options.config,
  };
  const mediaStore = options.mediaStore ?? new LocalMediaStore(mediaDir);
  const { app } = createWebApp({
    db,
    config,
    mediaStore,
    logger: options.logger ?? createLogger("silent", 1),
    ...(options.uiDir ? { uiDir: options.uiDir } : {}),
  });

  return {
    app,
    config,
    mediaDir,
    close: async () => {
      await rm(mediaDir, { recursive: true, force: true });
    },
  };
}
