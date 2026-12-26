import { expect, test } from "@playwright/test";

test("the alignment timeline shows look-ahead and tie artefacts", async ({
  page,
}) => {
  await page.goto("multi-stream/synchronization/");
  const figure = page.getByRole("figure", { name: "Alignment timeline" });
  await expect(figure.getByTestId("early")).not.toHaveText("0");
  await expect(figure.getByTestId("divergence")).toHaveText("19.96");
  await figure.getByLabel("Equal timestamps").selectOption("batch");
  await expect(figure.getByTestId("divergence")).toHaveText("0.00");
  await figure.getByLabel("Order and cut by").selectOption("receipt");
  await expect(figure.getByTestId("early")).toHaveText("0");
  await figure.getByRole("slider", { name: "Decision time" }).fill("600");
  await expect(figure.getByTestId("leader")).toHaveText("Bybit");
});
