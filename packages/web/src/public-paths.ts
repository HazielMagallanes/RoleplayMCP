/** Routes that stay reachable without the API token. */
export const PUBLIC_API_PATHS = new Set([
  "/api/health",
  "/api/session",
  "/api/openapi.json",
  "/api/docs",
  "/api/docs/scalar.js",
]);
