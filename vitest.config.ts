import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    include: ["scripts/opencode/**/*.test.ts"],
    coverage: {
      provider: "v8",
      reporter: ["text", "lcov"],
      include: ["scripts/opencode/**/*.ts"],
      exclude: ["scripts/opencode/**/*.test.ts"],
    },
  },
});
