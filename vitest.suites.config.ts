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
    coverage: {
      provider: "v8",
      reporter: ["json"],
      include: [
        "packages/*/src/**/*.{ts,tsx}",
        "scripts/opencode/**/*.ts",
        "integrations/opencode/plugins/roleplay-enforcer/{logic,runtime}.ts",
      ],
      exclude: [
        "**/*.test.{ts,tsx}",
        "**/*.d.ts",
        "packages/contracts/src/index.ts",
        "packages/core/src/index.ts",
        "packages/mcp/src/index.ts",
        "packages/web/src/index.ts",
        "packages/ui/src/main.tsx",
      ],
    },
  },
});
