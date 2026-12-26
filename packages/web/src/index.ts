import {
  LocalMediaStore,
  createDatabase,
  createLogger,
  loadConfig,
  loadEnvFiles,
  preparePackagedRuntime,
} from "@roleplay/core";
import { serve } from "@hono/node-server";
import { spawn } from "node:child_process";
import { createWebApp } from "./app.js";
import { OpenCodeServer, chatWorkspaceDirectory } from "./chat/opencode-server.js";
import { CampaignChatService } from "./chat/service.js";

function openBrowser(url: string): void {
  const [command, args] =
    process.platform === "win32"
      ? ["cmd", ["/c", "start", "", url]]
      : process.platform === "darwin"
        ? ["open", [url]]
        : ["xdg-open", [url]];
  const child = spawn(command, args, { detached: true, stdio: "ignore" });
  child.on("error", () => undefined);
  child.unref();
}

loadEnvFiles();
if (process.env.ROLEPLAY_PACKAGED === "1") await preparePackagedRuntime();
const config = loadConfig();
const logger = createLogger(config.logLevel, 1);
const database = createDatabase(config.databaseUrl, { max: 10 });
const mediaStore = new LocalMediaStore(config.mediaDir);
const desktop = process.env.ROLEPLAY_DESKTOP === "1";
const chat = desktop
  ? (() => {
      const workspaceDir = chatWorkspaceDirectory(config.importDir);
      const openCode = new OpenCodeServer({
        cwd: workspaceDir,
        env: process.env,
      });
      return new CampaignChatService({
        db: database.db,
        connect: () => openCode.ensureStarted(),
        closeConnection: () => openCode.stop(),
        workspaceDir,
        logger,
      });
    })()
  : undefined;
const { app } = createWebApp({
  db: database.db,
  config,
  mediaStore,
  logger,
  desktop,
  serveUi: !desktop,
  ...(chat ? { chat } : {}),
});

const server = serve(
  {
    fetch: app.fetch,
    hostname: config.webHost,
    port: config.webPort,
  },
  (info) => {
    logger.info(
      {
        host: config.webHost,
        port: info.port,
        ui: `http://${config.webHost}:${info.port}`,
        mcp: `http://${config.webHost}:${info.port}/mcp`,
        docs: `http://${config.webHost}:${info.port}/api/docs`,
      },
      desktop ? "roleplay desktop api listening" : "roleplay web listening",
    );
    if (!desktop && process.env.ROLEPLAY_OPEN_BROWSER === "1") {
      openBrowser(`http://${config.webHost}:${info.port}`);
    }
  },
);

const SHUTDOWN_TIMEOUT_MS = 10_000;
let shuttingDown = false;
async function shutdown(signal: string, exitCode = 0): Promise<void> {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info({ signal }, "shutting down roleplay web");
  await Promise.race([
    new Promise<void>((resolve) => {
      server.close(() => resolve());
      if ("closeIdleConnections" in server) server.closeIdleConnections();
    }),
    new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, SHUTDOWN_TIMEOUT_MS);
      timer.unref?.();
    }),
  ]);
  try {
    await chat?.close();
  } catch (error) {
    logger.error({ err: error }, "chat close failed");
  }
  try {
    await database.close();
  } catch (error) {
    logger.error({ err: error }, "database close failed");
  }
  process.exit(exitCode);
}

process.on("SIGINT", () => void shutdown("SIGINT", 0));
process.on("SIGTERM", () => void shutdown("SIGTERM", 0));
process.on("uncaughtException", (error) => {
  logger.error({ err: error }, "uncaught exception");
  void shutdown("uncaughtException", 1);
});
process.on("unhandledRejection", (reason) => {
  logger.error({ err: reason }, "unhandled rejection");
  void shutdown("unhandledRejection", 1);
});
