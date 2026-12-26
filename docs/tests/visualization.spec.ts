import { expect, test } from "@playwright/test";

const lab = "visualization/laboratory/";

test("every laboratory view renders without errors", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (e) => {
    if (e.type() === "error") errors.push(e.text());
  });
  await page.goto(lab);
  const method = page.getByLabel("Visualization method");
  const ids = await method
    .locator("option")
    .evaluateAll((o) => o.map((x) => (x as HTMLOptionElement).value));
  expect(ids.length).toBeGreaterThanOrEqual(27);
  for (const id of ids) {
    await method.selectOption(id);
    await expect(
      page
        .locator(".viz canvas, .viz svg[role=application], .viz table")
        .first(),
    ).toBeVisible();
    await expect(page.locator(".viz")).not.toContainText("NaN");
  }
  expect(errors).toEqual([]);
});

test("replay, injected events and the keyboard work", async ({ page }) => {
  await page.goto(lab);
  const second = page.getByRole("slider", { name: /^Second/ });
  await second.fill("40");
  await page.getByRole("button", { name: "Step", exact: true }).click();
  await expect(second).toHaveValue("41");
  const field = page.locator(".viz canvas").first();
  const readout = page.locator(".viz-readout").first();
  await field.focus();
  const before = await readout.textContent();
  await field.press("ArrowLeft");
  await field.press("ArrowUp");
  await expect(readout).not.toHaveText(before!);
  await page.getByRole("button", { name: "Add sell here" }).click();
  await expect(page.getByText(/Added: sell 30 at 41 s/)).toBeVisible();
});

test("an absorption response stays pending until observable", async ({
  page,
}) => {
  await page.goto("visualization/experimental/absorption-response/");
  await page.getByRole("slider", { name: /^Second/ }).fill("50");
  await expect(page.locator(".viz")).toContainText(/[1-9] pending/);
});

test("usable at 390px", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(lab);
  for (const id of [
    "memory",
    "clocks",
    "raster",
    "surface",
    "counterexamples",
  ]) {
    await page.getByLabel("Visualization method").selectOption(id);
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(overflow, id).toBeLessThanOrEqual(1);
  }
});
