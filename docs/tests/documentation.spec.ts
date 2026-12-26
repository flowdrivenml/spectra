import { readdirSync, readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";

const header = (page: Page) =>
  page.getByRole("navigation", { name: "Site sections" });
const versions = (page: Page) =>
  page.getByRole("navigation", { name: "Documentation version" });
const sidebar = (page: Page) => page.locator("#nd-sidebar");

test("the header switches section and documentation version", async ({
  page,
}) => {
  await page.goto("proposal/executive-summary/");
  await expect(versions(page)).toHaveCount(0);
  await header(page).getByRole("link", { name: "Documentation" }).click();
  await expect(page).toHaveURL(/documentation\/next\/$/);
  await expect(page.locator("h1")).toContainText("Spectra documentation: Next");
  await versions(page).getByRole("link", { name: "Stable" }).click();
  await expect(page.locator("h1")).toContainText(
    "Spectra documentation: Stable",
  );
  await expect(page.getByText("No release has been approved.")).toBeVisible();
  await header(page).getByRole("link", { name: "Engineering" }).click();
  await expect(page).toHaveURL(/engineering\/$/);
  await header(page).getByRole("link", { name: "Design Proposal" }).click();
  await expect(page).toHaveURL(/proposal\/executive-summary\/$/);
});

test("sidebars are independent", async ({ page }) => {
  for (const [from, present, absent] of [
    ["proposal/executive-summary/", "proposal/", "engineering/"],
    ["engineering/", "engineering/", "proposal/"],
    ["documentation/next/", "documentation/next/", "proposal/"],
  ]) {
    await page.goto(from);
    const links = sidebar(page).locator(`a[href^="/spectra/${present}"]`);
    await expect(links.first()).toBeAttached();
    await expect(
      sidebar(page).locator(`a[href^="/spectra/${absent}"]`),
    ).toHaveCount(0);
  }
});

test("search stays inside the section", async ({ page }) => {
  for (const [from, query, inside] of [
    ["engineering/", "review", /\/engineering\//],
    ["documentation/next/", "release", /\/documentation\/next\//],
    ["proposal/executive-summary/", "review", /^(?!.*\/(engineering|docum))/],
  ] as const) {
    await page.goto(from);
    await page.waitForLoadState("networkidle");
    await page.keyboard.press("Control+k");
    const dialog = page.getByRole("dialog");
    await dialog.locator("input").fill(query);
    await expect(dialog.getByText(/^Searching /)).toBeVisible();
    const results = dialog.getByRole("option");
    await expect(results.first()).toBeVisible();
    await results.first().click();
    await expect(page).toHaveURL(inside);
  }
});

test("the switcher fits a phone", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 700 });
  await page.goto("documentation/next/");
  for (const name of ["Proposal", "Docs", "Engineering"])
    await expect(header(page).getByRole("link", { name })).toBeInViewport();
  await expect(
    versions(page).getByRole("link", { name: "Stable" }),
  ).toBeInViewport();
});

// Implementation pages name their design pages; the reverse link is derived.
const directory = "content/documentation/next";
for (const file of readdirSync(directory, {
  recursive: true,
  encoding: "utf8",
}).filter((f) => f.endsWith(".mdx"))) {
  const block = readFileSync(`${directory}/${file}`, "utf8");
  const proposal = block.match(/^---\n[\s\S]*?^proposal: (.+)$/m)?.[1];
  if (!proposal) continue;
  const route = ("documentation/next/" + file)
    .replace(/\.mdx$/, "/")
    .replace(/index\/$/, "");
  test("links both ways: " + route, async ({ page }) => {
    const targets = proposal
      .split(",")
      .map((s) => s.trim().replace(/\/index$/, ""));
    for (const target of targets) {
      await page.goto(route);
      await page.locator(`.counterparts a[href$="/${target}/"]`).click();
      await expect(
        page.locator(`.counterparts a[href$="/${route}"]`),
      ).toBeVisible();
    }
  });
}
