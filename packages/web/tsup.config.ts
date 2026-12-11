import { defineConfig } from "tsup";

export default defineConfig({
  entry: ["src/index.ts"],
  format: ["esm"],
  platform: "node",
  target: "node24",
  bundle: true,
  splitting: false,
  sourcemap: false,
  clean: true,
  noExternal: [/^@roleplay\//],
  external: ["sharp"],
  banner: {
    js: "#!/usr/bin/env node",
  },
});
