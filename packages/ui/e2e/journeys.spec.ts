import { expect, test } from "@playwright/test";
import { E2E_API_TOKEN, E2E_DEMO_SLUG, E2E_PORT } from "../../../tests/e2e/constants";

const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAoAAAAKCAYAAACNMs+9AAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAFklEQVQYlWMQkdP4TwxmGFUoQtfgAQBnLYbFEKfWTwAAAABJRU5ErkJggg==",
  "base64",
);

test("requires a valid token before loading the codex", async ({ browser }) => {
  const context = await browser.newContext({
    baseURL: `http://127.0.0.1:${E2E_PORT}`,
    storageState: { cookies: [], origins: [] },
  });
  const page = await context.newPage();
  try {
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1, name: "Unlock the codex" })).toBeVisible();
    await page.getByLabel("Token").fill("wrong-token");
    await page.getByRole("button", { name: "Unlock" }).click();
    await expect(page.getByRole("alert")).toContainText("Invalid token.");
    await page.getByLabel("Token").fill(E2E_API_TOKEN);
    await page.getByRole("button", { name: "Unlock" }).click();
    await page.waitForURL(new RegExp(`/c/${E2E_DEMO_SLUG}$`));
    await expect(page.getByRole("heading", { level: 1, name: "The Ashen Crown" })).toBeVisible();
  } finally {
    await context.close();
  }
});

test("uploads and removes a player-character portrait from a character sheet", async ({ page }) => {
  await page.goto(`/c/${E2E_DEMO_SLUG}/characters/Kael`);
  await expect(page.getByRole("heading", { level: 1, name: "Kael" })).toBeVisible();
  await page.locator('input[type="file"]').setInputFiles({
    name: "kael-portrait.png",
    mimeType: "image/png",
    buffer: PNG,
  });
  await expect(page.getByText("Image updated.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Replace image" })).toBeVisible();

  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "Remove image" }).click();
  await expect(page.getByText("Image removed.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Upload portrait" })).toBeVisible();
});

test("opens item and skill cards to read full details", async ({ page }) => {
  await page.goto(`/c/${E2E_DEMO_SLUG}/items`);
  const itemTrigger = page.getByRole("button", { name: "Open details for Guild token" });
  await itemTrigger.click();
  const itemDialog = page.getByRole("dialog", { name: "Guild token" });
  await expect(itemDialog).toBeVisible();
  await expect(
    itemDialog.getByText(
      "Given to those who did the Guild a favor it cannot publicly acknowledge.",
    ),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(itemDialog).toBeHidden();
  await expect(itemTrigger).toBeFocused();

  await page.goto(`/c/${E2E_DEMO_SLUG}/skills`);
  const skillTrigger = page.getByRole("button", { name: "Open details for Shadowstep" });
  await skillTrigger.click();
  const skillDialog = page.getByRole("dialog", { name: "Shadowstep" });
  await expect(skillDialog).toBeVisible();
  await expect(skillDialog.getByText("Move unseen through crowds and alleys.")).toBeVisible();
  await skillDialog.getByRole("button", { name: "Close" }).click();
  await expect(skillDialog).toBeHidden();
  await expect(skillTrigger).toBeFocused();
});
