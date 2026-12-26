import { expect, test } from "@playwright/test";
import inventory from "../data/inventory.json" with { type: "json" };

const total = inventory.components.length;

test("inventory filters and opens details by keyboard", async ({ page }) => {
  await page.goto("engineering/inventory/");
  const count = page.getByTestId("inv-count");
  await expect(count).toHaveText(`${total} of ${total} components`);
  await page
    .getByRole("searchbox", { name: "Search" })
    .fill("merging.ordering");
  await expect(count).toHaveText(`1 of ${total} components`);
  const name = page.locator(".inv-table tbody button");
  await name.focus();
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("Automated checks");
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(name).toBeFocused();
});

test("the dependency view follows the selection", async ({ page }) => {
  await page.goto("engineering/inventory/");
  await page
    .getByRole("combobox", { name: "Component", exact: true })
    .selectOption("merging.ordering");
  await expect(page.getByTestId("inv-affected")).toContainText(
    "merging.ordering",
  );
});

test("the inventory fits a 390px screen", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  for (const path of ["engineering/", "engineering/inventory/"]) {
    await page.goto(path);
    await expect(page.locator(".inv-source").first()).toBeVisible();
    const overflow = await page.evaluate(
      () =>
        document.documentElement.scrollWidth -
        document.documentElement.clientWidth,
    );
    expect(overflow, path).toBeLessThanOrEqual(1);
  }
});

test("removed collaboration pages are gone and unlinked", async ({ page }) => {
  for (const path of [
    "collaboration/",
    "collaboration/start-here/",
    "engineering/authentication/",
    "engineering/transparency/",
    "foundations/component-matrix/",
  ]) {
    const response = await page.goto(path);
    expect(response?.status(), path).toBe(404);
  }
  await page.goto("proposal/executive-summary/");
  await expect(
    page.locator(
      'a[href*="collaboration"], a[href*="foundations/"][href*="component"]',
    ),
  ).toHaveCount(0);
});

test("search no longer finds collaboration pages", async ({ page }) => {
  await page.goto("proposal/executive-summary/");
  await page.waitForLoadState("networkidle");
  await page.keyboard.press("Control+k");
  const dialog = page.getByRole("dialog");
  await dialog.locator("input").fill("sampling");
  await expect(dialog.getByRole("option").first()).toBeVisible();
  await dialog.locator("input").fill("maintainership");
  await expect(dialog.getByRole("option")).toHaveCount(0);
});
