import { test, expect } from "@playwright/test";
import { latencySample } from "../data/benchmark/latency";
import {
  amdahl,
  efficiency,
  mm1Sojourn,
  nested,
  percentile,
  speedup,
  withinTolerance,
} from "../lib/benchmark/stats";

test("nearest-rank percentiles", () => {
  const values = Array.from({ length: 1000 }, (_, i) => 1000 - i);
  expect(percentile(values, 0.5)).toBe(500);
  expect(percentile(values, 0.99)).toBe(990);
  expect(percentile(values, 0.999)).toBe(999);
  expect(percentile(values, 1)).toBe(1000);
  expect(percentile([7], 0.5)).toBe(7);
  expect(values[0]).toBe(1000); // input is not reordered
  expect(() => percentile([], 0.5)).toThrow();
  expect(() => percentile([1], 0)).toThrow();
});

test("speedup, efficiency and Amdahl", () => {
  expect(speedup(12, 3)).toBe(4);
  expect(efficiency(4, 8)).toBe(0.5);
  expect(amdahl(0, 100)).toBe(1);
  expect(amdahl(1, 8)).toBeCloseTo(8);
  expect(amdahl(0.5, 2)).toBeCloseTo(4 / 3);
  expect(amdahl(0.9, 1e12)).toBeCloseTo(10);
  const gains = nested(3, [0.6, 0.4, 0.7]);
  expect(gains).toHaveLength(4);
  expect(gains[1]).toBeCloseTo(amdahl(0.6, 3));
  // Nested shares compose into one product share of the full run.
  expect(gains[3]).toBeCloseTo(amdahl(0.6 * 0.4 * 0.7, 3));
  expect(mm1Sojourn(0.8)).toBeCloseTo(5);
});

test("tolerance comparison", () => {
  const t = { abs: 1e-9, rel: 1e-6 };
  expect(withinTolerance(1e6, 1e6 + 0.5, t)).toBe(true);
  expect(withinTolerance(1e6, 1e6 + 2, t)).toBe(false);
  expect(withinTolerance(0, 5e-10, t)).toBe(true);
  expect(withinTolerance(0, 1e-8, t)).toBe(false);
  expect(withinTolerance(NaN, NaN, t)).toBe(true);
  expect(withinTolerance(NaN, 0, t)).toBe(false);
  expect(withinTolerance(Infinity, Infinity, t)).toBe(true);
  expect(withinTolerance(Infinity, -Infinity, t)).toBe(false);
  expect(withinTolerance(Infinity, 1e300, t)).toBe(false);
  expect(withinTolerance(1, 1, { abs: 0, rel: 0 })).toBe(true);
});

test("illustrative latency sample is deterministic", () => {
  const a = latencySample(5000, 0.005, 200);
  expect(a).toEqual(latencySample(5000, 0.005, 200));
  const calm = latencySample(5000, 0, 200);
  expect(a.every((v, i) => v >= calm[i])).toBe(true);
  const many = latencySample(5000, 0.03, 200);
  expect(percentile(many, 0.99)).toBeGreaterThan(5 * percentile(calm, 0.99));
  expect(percentile(many, 0.5)).toBeLessThan(1.1 * percentile(calm, 0.5));
});
