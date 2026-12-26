import { expect, test } from "@playwright/test";

test("selecting a FinThesis component shows where it goes", async ({
  page,
}) => {
  await page.goto("foundations/finthesis-extraction-map/");
  await page
    .getByRole("combobox", { name: "FinThesis component" })
    .selectOption("merge");
  await expect(page.getByTestId("extraction-target")).toContainText(
    "Event merging",
  );
});

test("representation diagram and memory visualizer respond", async ({
  page,
}) => {
  await page.goto("canonical/philosophy/");
  await page.getByRole("button", { name: "Decimal record" }).last().click();
  await expect(page.getByTestId("physical-price")).toHaveText("Decimal 100.25");
  await page.goto("canonical/memory-layouts/");
  await expect(page.getByTestId("per-record")).toHaveText("40 B");
  await page.getByRole("combobox", { name: "Layout" }).selectOption("soa");
  await expect(page.getByTestId("per-record")).toHaveText("33 B");
});

test("profiles report incompatibilities", async ({ page }) => {
  await page.goto("canonical/custom-representations/");
  await expect(page.getByTestId("verdict")).toHaveText("Compatible");
  await page.getByRole("checkbox", { name: "Deduplication" }).check();
  await expect(page.getByTestId("verdict")).toContainText("Rejected");
});
