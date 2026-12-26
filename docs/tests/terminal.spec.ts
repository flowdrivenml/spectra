import { expect, test, type Page } from "@playwright/test";

const open = async (page: Page) => {
  await page.goto("terminal/preview/");
  const figure = page.getByRole("figure", { name: "Spectra Terminal preview" });
  await expect(figure.locator("svg.tui-screen")).toBeVisible();
  return figure;
};

test("guided workflow runs to the report with buttons", async ({ page }) => {
  const figure = await open(page);
  const next = figure.locator(".tui-next");
  while (await next.isEnabled()) await next.click();
  await expect(next).toHaveText("Workflow complete");
  await expect(figure.locator("svg.tui-screen")).toContainText(
    "48.0M of 48.0M",
  );
});

test("guided workflow follows the keyboard", async ({ page }) => {
  const figure = await open(page);
  const screen = figure.getByRole("group", { name: /^Terminal screen/ });
  await screen.focus();
  await page.keyboard.press("Enter");
  await expect(figure.locator("svg.tui-screen")).toContainText(
    "btc_microstructure: files",
  );
  await page.keyboard.press("ArrowLeft");
  await expect(figure.locator(".tui-next")).toHaveText("Press Enter");
});

test("screens respond to keys and buttons", async ({ page }) => {
  const figure = await open(page);
  await figure.getByRole("button", { name: "Explore screens" }).click();
  await figure.getByRole("button", { name: "Feature selection" }).click();
  const svg = figure.locator("svg.tui-screen");
  await figure.getByRole("button", { name: "j", exact: true }).click();
  await figure.getByRole("group", { name: /^Terminal screen/ }).focus();
  await page.keyboard.press("Space");
  await expect(svg).toContainText("[x] Order flow imbalance");
  await figure.getByRole("button", { name: "Execution monitor" }).click();
  await figure.getByRole("button", { name: "r", exact: true }).click();
  await figure.getByRole("button", { name: "Run clock" }).click();
  await expect(svg).toContainText("RUNNING");
});

test("fits a narrow window without widening the page", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  const figure = await open(page);
  await expect(figure.getByRole("combobox")).toHaveValue("80x24");
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
});
