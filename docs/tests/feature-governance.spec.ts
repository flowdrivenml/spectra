import { expect, test } from "@playwright/test";
import snapshot from "../data/governance/snapshot.json" with { type: "json" };
import {
  dimensionState,
  downstream,
  filter,
  history,
  leaves,
  needs,
  neighbourhood,
  progress,
  states,
  type Component,
  type Snapshot,
} from "../lib/transparency";

const data = snapshot as unknown as Snapshot;
const real = leaves(data.components);

// Invented components; none of this is a real review record.
function fake(id: string, more: Partial<Component> = {}): Component {
  return {
    ...real[0],
    id,
    name: id,
    group: false,
    criticality: "R0",
    requirement: "all",
    implementation: "implemented",
    paths: [],
    description: "",
    dependencies: [],
    dependents: [],
    required_dimensions: ["testing"],
    completed_dimensions: [],
    overall: "unreviewed",
    history: [],
    reviews: {},
    ...more,
  };
}
const review = (state: "approved" | "unreviewed" | "stale") => ({
  state,
  dimensions: { testing: state },
  reviewed_revision: null,
  freshness: "not_reviewed" as const,
});
const two = [{ id: "a" }, { id: "b" }];

test("one maintainer's approval is partial, never approved", () => {
  const c = fake("x", {
    reviews: { a: review("approved"), b: review("unreviewed") },
  });
  expect(dimensionState(c, "testing", two)).toBe("partial");
  expect(dimensionState(c, "memory", two)).toBe("not_applicable");
  expect(needs(c, "a")).toBe(false);
  expect(needs(c, "b")).toBe(true);
});

test("stale and exempt dimensions stay distinct", () => {
  const stale = fake("x", {
    reviews: { a: review("stale"), b: review("approved") },
  });
  expect(dimensionState(stale, "testing", two)).toBe("stale");
  const optional = fake("y", { requirement: "none" });
  expect(dimensionState(optional, "testing", two)).toBe("exempt");
});

test("filters combine and skip groups", () => {
  const all = [
    fake("area", { group: true }),
    fake("area.one", { description: "merge ordering" }),
    fake("other.two", { criticality: "R2", overall: "exempt" }),
  ];
  expect(filter(all, {}).map((c) => c.id)).toEqual(["area.one", "other.two"]);
  expect(filter(all, { search: "MERGE order" })).toHaveLength(1);
  expect(filter(all, { overall: "pending" }).map((c) => c.id)).toEqual([
    "area.one",
  ]);
  expect(filter(all, { area: "other", criticality: "R0" })).toHaveLength(0);
});

test("downstream follows dependents and survives a cycle", () => {
  const all = [
    fake("a", { dependents: ["b"] }),
    fake("b", { dependents: ["c"], dependencies: ["a"] }),
    fake("c", { dependents: ["a"], dependencies: ["b"] }),
  ];
  expect(downstream(all, "a")).toEqual(["b", "c"]);
  const near = neighbourhood(all, "b")!;
  expect(near.edges).toEqual([
    ["a", "b"],
    ["b", "c"],
  ]);
  expect(near.nodes.b.tag).toContain("Pending");
});

test("a large neighbourhood lists what it does not draw", () => {
  const many = Array.from({ length: 9 }, (_, i) => `d${i}`);
  const all = [
    fake("root", { dependents: many }),
    ...many.map((id) => fake(id, { dependencies: ["root"] })),
  ];
  const near = neighbourhood(all, "root", 5)!;
  expect(Object.keys(near.nodes)).toHaveLength(6);
  expect(near.hiddenUsedBy).toHaveLength(4);
});

test("every state has its own symbol and word", () => {
  const values = Object.values(states);
  expect(new Set(values.map(([s]) => s)).size).toBe(values.length);
  expect(new Set(values.map(([, l]) => l)).size).toBe(values.length);
});

test("the snapshot's totals agree with its components", () => {
  const m = data.metrics;
  expect(real).toHaveLength(m.registered);
  const count = (key: string) =>
    real.filter((c) => c.implementation === key).length;
  for (const key of ["planned", "implemented", "partial", "prototype"] as const)
    expect(count(key)).toBe(m[key]);
  expect(
    progress(data.components)
      .flatMap(([, row]) => Object.values(row))
      .reduce((a, b) => a + b, 0),
  ).toBe(m.registered);
  expect(
    filter(data.components, { criticality: "R0", overall: "pending" }),
  ).toHaveLength(m.critical_awaiting_review);
});

test("nothing is shown as reviewed without an authenticated record", () => {
  const counted = history(data.components).filter((h) => h.authenticated);
  if (counted.length) return; // Real reviews have since been recorded.
  for (const c of real) {
    expect(["approved", "partial"]).not.toContain(c.overall);
    expect(c.completed_dimensions).toEqual([]);
  }
});

test("test reviewers never reach the published snapshot", () => {
  expect(data.maintainers.map((m) => m.id).sort()).toEqual(["faiyaz", "pavlo"]);
});
