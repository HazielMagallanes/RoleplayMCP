import { fileURLToPath, URL } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      "@roleplay/ui/api": fileURLToPath(new URL("./packages/ui/src/lib/api.ts", import.meta.url)),
    },
  },
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
    globalSetup: ["tests/support/global-setup.ts"],
    // The database harness gives each fork its own database. Keeping forks
    // isolated lets files run in parallel without truncating each other's data.
    pool: "forks",
    testTimeout: 60_000,
    hookTimeout: 120_000,
  },
});
