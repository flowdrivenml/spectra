import { expect, test } from "@playwright/test";
import navigation from "../navigation.json" with { type: "json" };
import { sectionOf, sections } from "../lib/sections";

test("every address belongs to one section", () => {
  expect(sectionOf("/")).toBe("proposal");
  expect(sectionOf("/collaboration/governance/")).toBe("proposal");
  expect(sectionOf("/engineering")).toBe("engineering");
  expect(sectionOf("/documentation/next/#x")).toBe("documentation/next");
  expect(sectionOf("/documentation/stable/")).toBe("documentation/stable");
  expect(sectionOf("/engineering-notes")).toBe("proposal");
});

test("each section has its own tree", () => {
  expect(Object.keys(navigation).sort()).toEqual(Object.keys(sections).sort());
  for (const [section, items] of Object.entries(navigation)) {
    const names = JSON.stringify(items).match(/"[a-z-]+\/[a-z0-9/-]+"/g) ?? [];
    for (const name of names) {
      // Section keys also appear as the `directory` of a tree.
      expect(sectionOf(name.slice(1, -1)), name).toBe(section);
    }
  }
});
