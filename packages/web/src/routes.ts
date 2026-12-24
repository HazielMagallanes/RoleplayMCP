import { registerMcpRoutes } from "./routes/mcp.js";
import { registerMediaRoutes } from "./routes/media.js";
import { registerOpenApi } from "./routes/openapi.js";
import { registerReadRoutes } from "./routes/reads.js";
import { registerSessionRoutes } from "./routes/session.js";
import { registerWriteRoutes } from "./routes/writes.js";
import type { App, RegisteredWebAppOptions } from "./types.js";

export function registerRoutes(app: App, options: RegisteredWebAppOptions): void {
  registerSessionRoutes(app, options);
  registerReadRoutes(app, options);
  registerWriteRoutes(app, options);
  registerMediaRoutes(app, options);
  registerMcpRoutes(app, options);
  registerOpenApi(app);
}
