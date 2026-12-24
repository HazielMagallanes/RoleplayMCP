import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { E2E_DEMO_SLUG } from "../../../tests/e2e/constants";

async function expectNoAxeViolations(page: Page, label: string): Promise<void> {
  const results = await new AxeBuilder({ page }).analyze();
  expect(
    results.violations.map((violation) => ({
      id: violation.id,
      impact: violation.impact,
      nodes: violation.nodes.map((node) => ({
        target: node.target,
        failureSummary: node.failureSummary,
      })),
    })),
    label,
  ).toEqual([]);
}

test("Spanish pages stay free of axe violations", async ({ page }) => {
  await page.goto(`/c/${E2E_DEMO_SLUG}`);
  await expect(page.getByRole("heading", { level: 1, name: "The Ashen Crown" })).toBeVisible();
  await page.getByRole("combobox", { name: "Language" }).selectOption("es");
  await expect(page.getByRole("combobox", { name: "Idioma" })).toBeVisible();

  for (const path of [
    `/c/${E2E_DEMO_SLUG}`,
    `/c/${E2E_DEMO_SLUG}/characters`,
    `/c/${E2E_DEMO_SLUG}/characters/Kael`,
    `/c/${E2E_DEMO_SLUG}/timeline`,
    `/c/${E2E_DEMO_SLUG}/settings`,
  ]) {
    await page.goto(path);
    await expect(page.locator(".skeleton")).toHaveCount(0);
    await expect(page.locator("h1")).toBeVisible();
    await expectNoAxeViolations(page, `es ${path}`);
  }
});

test("mobile navigation and light-theme settings have no axe violations", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/c/${E2E_DEMO_SLUG}`);
  await expect(page.locator("h1")).toBeVisible();
  await page.getByRole("button", { name: "Main navigation" }).click();
  await expect(
    page
      .getByRole("navigation", { name: "Main navigation" })
      .getByRole("link", { name: "Characters" }),
  ).toBeVisible();
  await expectNoAxeViolations(page, "mobile navigation open");

  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(`/c/${E2E_DEMO_SLUG}/settings`);
  await expect(page.getByRole("heading", { level: 1, name: "Settings" })).toBeVisible();
  const preset = page.getByLabel("Preset");
  await preset.selectOption("parchment");
  await expect(preset).toHaveValue("parchment");
  await expectNoAxeViolations(page, "settings parchment preview");
});
