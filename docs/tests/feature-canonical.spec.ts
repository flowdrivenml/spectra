import { expect, test } from "@playwright/test";
import { check, estimate, profiles } from "../lib/canonical";
import { arrange } from "../components/diagrams/layout";

const shape = {
  price: "i64",
  quantity: "i64",
  time: "i64",
  metadata: "sequence",
} as const;

test("record estimates include padding and column alignment", () => {
  // 1 + 7 padding + 4 * 8 bytes.
  expect(estimate(shape, "aos", 100).total).toBe(4000);
  expect(estimate(shape, "soa", 100).total).toBe(3300);
  expect(estimate(shape, "columnar", 100).total).toBe(128 + 4 * 832);
  const decimal = { ...shape, price: "decimal", metadata: "none" } as const;
  expect(estimate(decimal, "aos", 1).total).toBe(40);
});

test("every preset profile is compatible with its own needs", () => {
  for (const { choices, needs } of Object.values(profiles))
    expect(check(choices, needs).filter((f) => f.level === "rejected")).toEqual(
      [],
    );
});

test("policies that drop required information are rejected", () => {
  const { choices, needs } = profiles.latency;
  const rejected = (patch: object, extra: object = {}) =>
    check({ ...choices, ...patch }, { ...needs, ...extra }).some(
      (f) => f.level === "rejected",
    );
  expect(rejected({ metadata: "none" })).toBe(true);
  expect(rejected({}, { dedup: true })).toBe(true);
  expect(rejected({ price: "f64" })).toBe(true);
  expect(rejected({ accumulator: "i64" })).toBe(true);
});
