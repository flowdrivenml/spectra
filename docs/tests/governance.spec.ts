import { expect, test } from "@playwright/test";
import snapshot from "../data/governance/snapshot.json" with { type: "json" };

const leaves = snapshot.components.filter((c) => !c.group);
const base = "engineering/transparency/";

test("inventory filters and opens details by keyboard", async ({ page }) => {
  await page.goto(base + "inventory/");
  const count = page.getByTestId("gov-count");
  await expect(count).toHaveText(
    `${leaves.length} of ${leaves.length} components`,
  );
  await page
    .getByRole("searchbox", { name: "Search" })
    .fill("merging.ordering");
  await expect(count).toHaveText(`1 of ${leaves.length} components`);
  const name = page.locator(".gov-table tbody button");
  await name.focus();
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("Outstanding verification");
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(name).toBeFocused();
});

test("states carry words, not only colour", async ({ page }) => {
  await page.goto(base + "verification/");
  const cell = page.locator(".gov-matrix .gov-state").first();
  await expect(cell).toContainText(/Pending|Approved|Partial|Stale|Exempt/);
  await page.getByLabel("Columns").selectOption("dimensions");
  await expect(
    page.getByRole("columnheader", { name: "Implementation" }),
  ).toBeVisible();
});

test("the dependency view follows the selection", async ({ page }) => {
  await page.goto(base + "dependencies/");
  await page
    .getByRole("combobox", { name: "Component", exact: true })
    .selectOption("merging.ordering");
  await expect(page.getByTestId("gov-affected")).toContainText(
    "merging.ordering",
  );
});

test("the dashboard fits a 390px screen", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  for (const path of ["", "inventory/", "verification/", "dependencies/"]) {
    await page.goto(base + path);
    await expect(page.locator(".gov, .gov-source").first()).toBeVisible();
    const overflow = await page.evaluate(
      () =>
        document.documentElement.scrollWidth -
        document.documentElement.clientWidth,
    );
    expect(overflow, path).toBeLessThanOrEqual(1);
  }
});
