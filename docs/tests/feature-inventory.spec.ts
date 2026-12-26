import { expect, test } from "@playwright/test";
import inventory from "../data/inventory.json" with { type: "json" };
import {
  downstream,
  filter,
  neighbourhood,
  progress,
  type Component,
  type Inventory,
} from "../lib/inventory";

const data = inventory as unknown as Inventory;

function fake(id: string, more: Partial<Component> = {}): Component {
  return { ...data.components[0], id, name: id, paths: [], ...more };
}

test("filters combine", () => {
  const all = [
    fake("area.one", { description: "merge ordering", criticality: "R0" }),
    fake("other.two", { description: "", criticality: "R2" }),
  ];
  expect(filter(all, {})).toHaveLength(2);
  expect(filter(all, { search: "MERGE order" })).toHaveLength(1);
  expect(filter(all, { area: "other", criticality: "R0" })).toHaveLength(0);
});

test("downstream follows dependents and survives a cycle", () => {
  const all = [
    fake("a", { dependencies: [], dependents: ["b"] }),
    fake("b", { dependencies: ["a"], dependents: ["c"] }),
    fake("c", { dependencies: ["b"], dependents: ["a"] }),
  ];
  expect(downstream(all, "a")).toEqual(["b", "c"]);
  expect(neighbourhood(all, "b")!.edges).toEqual([
    ["a", "b"],
    ["b", "c"],
  ]);
});

test("a large neighbourhood lists what it does not draw", () => {
  const many = Array.from({ length: 9 }, (_, i) => `d${i}`);
  const all = [
    fake("root", { dependencies: [], dependents: many }),
    ...many.map((id) => fake(id, { dependencies: ["root"], dependents: [] })),
  ];
  const near = neighbourhood(all, "root", 5)!;
  expect(Object.keys(near.nodes)).toHaveLength(6);
  expect(near.hiddenUsedBy).toHaveLength(4);
});

test("the inventory's totals agree with its components", () => {
  const m = data.metrics;
  expect(data.components).toHaveLength(m.registered);
  for (const key of ["planned", "implemented", "partial", "prototype"] as const)
    expect(
      data.components.filter((c) => c.implementation === key),
    ).toHaveLength(m[key]);
  expect(
    progress(data.components)
      .flatMap(([, row]) => Object.values(row))
      .reduce((a, b) => a + b, 0),
  ).toBe(m.registered);
});

test("the public inventory holds no personal review data", () => {
  expect(JSON.stringify(data)).not.toMatch(/reviewed_at|fingerprint|\.spectra/);
});
