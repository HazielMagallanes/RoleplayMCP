import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { fileURLToPath, URL } from "node:url";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
    },
  },
  server: {
    host: "127.0.0.1",
    port: 5173,
    proxy: {
      "/api": "http://127.0.0.1:4317",
      "/media": "http://127.0.0.1:4317",
      "/mcp": "http://127.0.0.1:4317",
    },
  },
  build: {
    outDir: "dist",
    sourcemap: false,
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            {
              name: "react",
              test: /node_modules[\\/](?:\.pnpm[\\/])?(?:react|react-dom|scheduler)@/,
              priority: 30,
            },
            {
              name: "router",
              test: /node_modules[\\/](?:\.pnpm[\\/])?react-router/,
              priority: 25,
            },
            {
              name: "query",
              test: /node_modules[\\/](?:\.pnpm[\\/])?@tanstack/,
              priority: 20,
            },
            {
              name: "i18n",
              test: /node_modules[\\/](?:\.pnpm[\\/])?(?:i18next|react-i18next|@formatjs|intl-messageformat)/,
              priority: 20,
            },
            {
              name: "markdown",
              test: /node_modules[\\/](?:\.pnpm[\\/])?(?:react-markdown|remark-|micromark|mdast-|hast-|unified|vfile|unist-)/,
              priority: 20,
            },
            {
              name: "vendor",
              test: /node_modules[\\/]/,
              priority: 10,
            },
          ],
        },
      },
    },
  },
});
