import { defineConfig } from "tsup";

export default defineConfig({
  entry: {
    "db/migrate": "src/db/migrate.ts",
  },
  format: ["esm"],
  platform: "node",
  target: "node24",
  bundle: true,
  splitting: false,
  sourcemap: false,
  clean: true,
  noExternal: [/^@roleplay\//],
});
