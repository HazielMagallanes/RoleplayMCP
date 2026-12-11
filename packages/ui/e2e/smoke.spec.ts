import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

// Requires the demo campaign (`pnpm seed:demo`) and a running API on :4317.
test("browse the codex and switch languages", async ({ page }) => {
  await page.goto("/c/the-ashen-crown");
  await expect(page.getByRole("heading", { level: 1, name: "The Ashen Crown" })).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Main navigation" })).toBeVisible();

  await page
    .getByRole("navigation", { name: "Main navigation" })
    .getByRole("link", { name: "Characters" })
    .click();
  await expect(page.getByRole("heading", { level: 1, name: "Characters" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Kael" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Mira Voss" })).toBeVisible();

  await page.getByRole("combobox", { name: "Language" }).selectOption("es");
  await expect(page.getByRole("heading", { level: 1, name: "Personajes" })).toBeVisible();
  await page.getByRole("combobox", { name: "Idioma" }).selectOption("en");
  await expect(page.getByRole("heading", { level: 1, name: "Characters" })).toBeVisible();
});

test("opens the mobile navigation", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/c/the-ashen-crown");
  await page.getByRole("button", { name: "Main navigation" }).click();
  await expect(
    page
      .getByRole("navigation", { name: "Main navigation" })
      .getByRole("link", { name: "Characters" }),
  ).toBeVisible();
});

test("has no serious accessibility violations on the overview", async ({ page }) => {
  await page.goto("/c/the-ashen-crown");
  await expect(page.getByRole("heading", { level: 1, name: "The Ashen Crown" })).toBeVisible();
  const results = await new AxeBuilder({ page }).analyze();
  const serious = results.violations.filter(
    (violation) => violation.impact === "serious" || violation.impact === "critical",
  );
  expect(serious).toEqual([]);
});

test("has no serious accessibility violations on main pages", async ({ page }) => {
  for (const path of [
    "/c/the-ashen-crown/characters",
    "/c/the-ashen-crown/items",
    "/c/the-ashen-crown/skills",
    "/c/the-ashen-crown/factions",
    "/c/the-ashen-crown/timeline",
    "/c/the-ashen-crown/world",
    "/c/the-ashen-crown/settings",
  ]) {
    await page.goto(path);
    await expect(page.locator(".skeleton")).toHaveCount(0);
    const results = await new AxeBuilder({ page }).analyze();
    expect(results.violations, path).toEqual([]);
  }
});

test("has no accessibility violations on the not-found page", async ({ page }) => {
  await page.goto("/c/the-ashen-crown/does-not-exist");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  const results = await new AxeBuilder({ page }).analyze();
  expect(results.violations).toEqual([]);
});

test("keeps utility colors and link affordances", async ({ page }) => {
  await page.goto("/c/the-ashen-crown");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  const styles = await page.evaluate(() => {
    const border = document.createElement("div");
    border.className = "border border-red-400/30";
    const link = document.createElement("a");
    link.href = "#";
    link.className = "text-[var(--accent)] underline";
    link.textContent = "style probe";
    document.body.append(border, link);
    const borderColor = getComputedStyle(border).borderColor;
    const linkColor = getComputedStyle(link).color;
    const decoration = getComputedStyle(link).textDecorationLine;
    border.remove();
    link.remove();
    return { borderColor, linkColor, decoration };
  });
  expect(styles.borderColor).not.toBe("rgb(42, 46, 53)");
  expect(styles.linkColor).not.toBe("rgb(230, 232, 234)");
  expect(styles.decoration).toBe("underline");
});

test("open a character sheet and settings", async ({ page }) => {
  await page.goto("/c/the-ashen-crown/characters");
  await page.getByRole("heading", { name: "Mira Voss" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Mira Voss" })).toBeVisible();
  await expect(page.getByText("One-eyed smuggler captain of the East Docks.")).toBeVisible();

  await page
    .getByRole("navigation", { name: "Main navigation" })
    .getByRole("link", { name: "Settings" })
    .click();
  await expect(page.getByRole("heading", { level: 1, name: "Settings" })).toBeVisible();
  await expect(page.getByText("Theme & palette")).toBeVisible();
});
