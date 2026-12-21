import { defineConfig, devices } from "@playwright/test";
import { E2E_PORT, E2E_STORAGE_STATE } from "../../tests/e2e/constants";

const browserNames = (process.env.E2E_BROWSERS ?? "chromium")
  .split(",")
  .map((name) => name.trim())
  .filter((name) => ["chromium", "firefox", "webkit"].includes(name));
const selectedBrowsers = browserNames.length > 0 ? browserNames : ["chromium"];
const projects = selectedBrowsers.map((name) => ({
  name,
  use: {
    ...devices[
      name === "chromium"
        ? "Desktop Chrome"
        : name === "firefox"
          ? "Desktop Firefox"
          : "Desktop Safari"
    ],
    locale: "en-US",
  },
}));

export default defineConfig({
  testDir: "./e2e",
  globalSetup: "../../tests/e2e/global-setup.ts",
  timeout: 30_000,
  expect: { timeout: 5_000 },
  fullyParallel: false,
  workers: projects.length > 1 ? 1 : undefined,
  reporter: "list",
  use: {
    baseURL: `http://127.0.0.1:${E2E_PORT}`,
    storageState: E2E_STORAGE_STATE,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects,
});
