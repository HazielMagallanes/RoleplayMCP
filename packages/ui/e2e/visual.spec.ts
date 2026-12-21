import { expect, test } from "@playwright/test";
import { E2E_DEMO_SLUG } from "../../../tests/e2e/constants";

test.skip(
  ({ browserName }) => browserName !== "chromium",
  "Visual baselines are Chromium/Linux only.",
);

test("overview visual baseline", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(`/c/${E2E_DEMO_SLUG}`);
  await expect(page.getByRole("heading", { level: 1, name: "The Ashen Crown" })).toBeVisible();
  await expect(page.locator(".skeleton")).toHaveCount(0);
  await expect(page).toHaveScreenshot("overview.png", {
    animations: "disabled",
    maxDiffPixelRatio: 0.01,
    fullPage: true,
  });
});

test("settings visual baseline in a light preset", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(`/c/${E2E_DEMO_SLUG}/settings`);
  await expect(page.getByRole("heading", { level: 1, name: "Settings" })).toBeVisible();
  await page.getByLabel("Preset").selectOption("parchment");
  await expect(page.getByLabel("Preset")).toHaveValue("parchment");
  await expect(page.locator(".skeleton")).toHaveCount(0);
  await expect(page).toHaveScreenshot("settings-parchment.png", {
    animations: "disabled",
    maxDiffPixelRatio: 0.01,
  });
});
