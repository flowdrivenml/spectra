import { expect, test } from "@playwright/test";

test("the strategy diagram follows its controls", async ({ page }) => {
  await page.goto("execution/cpu-scheduling/");
  const controls = page.getByRole("figure", { name: "Execution strategy" });
  await expect(controls.getByTestId("synchronization")).toHaveText(
    "Start and end of the run.",
  );
  await controls.getByLabel("Strategy").selectOption("S4");
  await expect(controls.getByTestId("movement")).toHaveText(
    "Every batch crosses two bounded queues.",
  );
  await controls.getByLabel("Strategy").selectOption("S0");
  await expect(controls.getByLabel("Worker count")).toBeDisabled();
  await expect(
    page.getByRole("figure", { name: "S0: Single-threaded sequential" }),
  ).toBeVisible();
});
