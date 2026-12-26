import { expect, test } from "@playwright/test";

test("cache line view follows the selected layout", async ({ page }) => {
  await page.goto("performance/cache-aware/");
  await expect(page.getByTestId("lines")).toHaveText("640");
  await page.getByRole("combobox", { name: "Layout" }).selectOption("soa");
  await expect(page.getByTestId("utilization")).toHaveText("100%");
});

test("memory budget estimate reacts to its inputs", async ({ page }) => {
  await page.goto("performance/memory/");
  const total = page.getByTestId("budget-total");
  const before = await total.textContent();
  await page
    .getByRole("combobox", { name: "Instruments" })
    .selectOption("1000");
  await expect(total).not.toHaveText(before!);
});
