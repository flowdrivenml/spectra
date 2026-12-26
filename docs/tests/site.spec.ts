import { readdirSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { operators } from "../lib/sampling/registry";

// Every content file is a page; the build already fails on unlisted ones.
const routes = readdirSync("content", { recursive: true, encoding: "utf8" })
  .filter((file) => file.endsWith(".mdx"))
  .map((file) => file.replace(/\.mdx$/, "").replace(/(^|\/)index$/, "") + "/");

function failures(page: Page) {
  const found: string[] = [];
  page.on("pageerror", (error) => found.push(String(error)));
  page.on("console", (message) => {
    if (message.type() === "error") found.push(message.text());
  });
  page.on("response", (response) => {
    if (response.status() >= 400)
      found.push(response.status() + " " + response.url());
  });
  return found;
}

for (const route of ["./", ...routes])
  test("loads without errors: " + route, async ({ page }) => {
    const found = failures(page);
    await page.goto(route);
    await expect(page.locator("h1")).toBeVisible();
    await page.reload();
    await expect(page.locator("h1")).toBeVisible();
    await page.waitForLoadState("networkidle");
    expect(found).toEqual([]);
    expect(await page.locator(".katex-error").count()).toBe(0);
  });

test("no horizontal page overflow on a phone", async ({ page }) => {
  test.setTimeout(routes.length * 1000);
  await page.setViewportSize({ width: 390, height: 844 });
  for (const route of ["./", ...routes]) {
    await page.goto(route);
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(overflow, route).toBeLessThanOrEqual(1);
  }
});

test("search finds a specification", async ({ page }) => {
  await page.goto("proposal/executive-summary/");
  // The shortcut is bound on hydration.
  await page.waitForLoadState("networkidle");
  await page.keyboard.press("Control+k");
  await page.getByRole("dialog").locator("input").fill("imbalance bars");
  await expect(
    page.getByRole("dialog").getByText("Tick imbalance bars").first(),
  ).toBeVisible();
});

test("dependency explorer updates shared work", async ({ page }) => {
  await page.goto("execution/computational-graph/");
  const shared = page.getByTestId("shared");
  const before = Number(await shared.textContent());
  await page
    .locator("figure.demo")
    .getByRole("button", { name: "VPIN", exact: true })
    .click();
  expect(Number(await shared.textContent())).toBeLessThan(before);
});

test("parameter sweep recalculates", async ({ page }) => {
  await page.goto("execution/parameter-sweeps/");
  await expect(page.getByTestId("combinations")).toHaveText("10,000");
  await page.getByLabel("EWMA half-lives", { exact: true }).fill("40");
  await expect(page.getByTestId("combinations")).toHaveText("20,000");
});

test("sampling, replay and VPIN respond to input", async ({ page }) => {
  await page.goto("features/sampling/laboratory/");
  const bars = page.getByTestId("bars");
  const before = await bars.textContent();
  await page.locator("figure.lab select").first().selectOption("volume");
  await expect(bars).not.toHaveText(before!);

  await page.goto("visualization/replay/");
  await page.getByRole("button", { name: "Step forward" }).click();
  await expect(page.getByTestId("position")).toHaveText("13");

  await page.goto("features/toxicity/vpin/");
  await page.getByLabel("Trades observed").fill("1");
  await expect(page.getByTestId("vpin")).toHaveText("warming up");
});

test("graph inspection works from the keyboard", async ({ page }) => {
  await page.goto("proposal/architecture/");
  await expect(
    page.locator(".composition .react-flow__node").first(),
  ).toBeVisible();
  await expect(
    page.locator(".composition .react-flow__edge").first(),
  ).toHaveCount(1);
  // The first diagram on the page is the composition map.
  const select = page.getByLabel("Inspect").nth(1);
  await select.focus();
  await select.selectOption({ label: "8 · Sampling" });
  await expect(page.locator(".node-info").first()).toContainText(
    "Boundary table",
  );
});

test("logos respect reduced motion", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("branding/logos/");
  const images = page.locator(".logo-card img");
  await expect(images).toHaveCount(4);
  for (const image of await images.all())
    await expect(image).toHaveAttribute("src", /\.png$/);
  await page.getByRole("button", { name: /Play/ }).first().click();
  await expect(images.first()).toHaveAttribute("src", /\.gif$/);
});

test("approval workflow follows the selected author", async ({ page }) => {
  await page.goto("collaboration/contribution-and-review/");
  const proposed = page.getByTestId("proposed");
  await expect(proposed).toContainText("Pavlo and Faiyaz");
  await page.getByRole("button", { name: "Approve" }).first().click();
  await expect(page.getByTestId("native")).toContainText("would allow");
  await expect(proposed).toContainText("waiting for Faiyaz");
  await page.getByRole("button", { name: "Faiyaz", exact: true }).click();
  await expect(proposed).toContainText("waiting for Pavlo");
});

test("branching workflow steps to release", async ({ page }) => {
  await page.goto("collaboration/repository-and-branching/");
  await page.getByRole("button", { name: "11. Release preparation" }).click();
  await expect(page.getByTestId("branch-step")).toContainText("released");
  await expect(page.getByText("release tag")).toBeVisible();
});

test("foundation views respond to selection", async ({ page }) => {
  await page.goto("foundations/component-matrix/");
  const count = page.getByTestId("inventory-count");
  const all = await count.textContent();
  await page.getByLabel("Repository").selectOption("Toxicflow");
  await expect(count).not.toHaveText(all!);

  await page.goto("foundations/finthesis/");
  await page.getByLabel("Starting point").selectOption("1");
  await expect(
    page.getByRole("button", { name: /^Normalization bypassed/ }),
  ).toBeVisible();

  await page.goto("proposal/architecture/");
  await page
    .locator(".composition-sources")
    .getByRole("button", { name: /^Toxicflow/ })
    .click();
  await expect(page.locator(".composition-detail li").first()).toContainText(
    "Toxicflow",
  );

  await page.goto("foundations/toxicflow-state-and-causality/");
  const total = page.getByTestId("gap-total");
  const naive = await total.textContent();
  await page.getByLabel("Treat recovery as a new segment").check();
  await expect(total).not.toHaveText(naive!);
});

for (const op of operators)
  test("demonstrates its specification: " + op.id, async ({ page }) => {
    await page.goto(op.docs.slice(1));
    // A page may also embed a comparison; take the single-method demonstration.
    const lab = page
      .locator("figure.lab")
      .filter({ hasText: "Demonstration:" });
    await expect(lab.getByTestId("bars")).toHaveText(
      String(op.example.closes.length),
    );
    await expect(
      page.locator(".worked tr[data-closes=true]").first(),
    ).toBeVisible();
  });

test("laboratory playback never shows the future", async ({ page }) => {
  await page.goto("features/sampling/tick-bars/");
  const lab = page.locator("figure.lab");
  await lab.getByRole("slider", { name: "Current event" }).fill("0");
  await expect(lab.getByTestId("bars")).toHaveText("0");
  await lab.getByRole("button", { name: "Step forward" }).click();
  await expect(lab.getByText(/^#1 · /)).toBeVisible();
});

test("OFI demonstration separates the recovery boundary", async ({ page }) => {
  await page.goto("features/order-flow/order-flow-imbalance/");
  const corrected = page.getByTestId("ofi-corrected");
  const contaminated = page.getByTestId("ofi-contaminated");
  await expect(corrected).not.toHaveText(await contaminated.innerText());
  await page.getByLabel("Feed interruption before quote").selectOption("0");
  await expect(corrected).toHaveText(await contaminated.innerText());
});
