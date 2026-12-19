import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    fileParallelism: false,
    testTimeout: 60_000,
    hookTimeout: 120_000,
    coverage: {
      provider: "v8",
      reporter: ["text", "lcov"],
      include: ["src/**/*.ts"],
      exclude: ["src/index.ts", "src/db/migrate.ts", "src/media/prune.ts", "src/seed/demo.ts"],
      thresholds: { statements: 75, branches: 67, functions: 74, lines: 79 },
    },
  },
});
