import { expect, test } from "@playwright/test";
import { demos, recursiveResiduals } from "../lib/features/demos/estimation";
import type { Demo, SequenceDemo, StreamDemo } from "../lib/features/types";

const find = (id: string) => demos.find((d) => d.id === id) as Demo;
const seq = (id: string) => find(id) as SequenceDemo;
const run = (id: string, input: number[], params = seq(id).example.params) =>
  seq(id).compute(input, params);
const stream = (d: StreamDemo, events: StreamDemo["example"]["events"]) => {
  let state = d.init(d.example.params);
  return events.map((e) => {
    const before = JSON.stringify(state);
    const out = d.step(state, e, d.example.params);
    expect(JSON.stringify(state)).toBe(before);
    state = out.state;
    return out.value;
  });
};

test("every example reproduces", () => {
  for (const d of demos) {
    if (d.kind === "stream")
      expect(stream(d, d.example.events)).toEqual(d.example.values);
    if (d.kind === "sequence")
      expect(d.compute(d.example.input, d.example.params).value).toBeCloseTo(
        d.example.value as number,
        8,
      );
  }
});

const y = [3, -1, 4, 1, 5, -9, 2, 6, 5, 3];

test("causal demonstrations are prefix invariant", () => {
  for (const id of [
    "estimation/kalman-filter",
    "estimation/exponentially-weighted-estimation",
    "regimes/page-cusum",
    "regimes/adaptive-rls-cusum",
    "regimes/regime-duration",
  ]) {
    const full = run(id, y).series!;
    expect(run(id, y.slice(0, 6)).series).toEqual(full.slice(0, 6));
  }
  const d = find("regimes/two-sided-cusum") as StreamDemo;
  expect(stream(d, d.example.events.slice(0, 5))).toEqual(
    d.example.values.slice(0, 5),
  );
});

test("recursive residual squares add up to the residual sum of squares", () => {
  const m = y.reduce((a, b) => a + b) / y.length;
  const rss = y.reduce((a, v) => a + (v - m) ** 2, 0);
  expect(recursiveResiduals(y).reduce((a, w) => a + w * w, 0)).toBeCloseTo(
    rss,
    10,
  );
});

test("recursive least squares equals the discounted batch solution", () => {
  const xy = [1, 2, -2, 1, 3, 5, 0, 7, 2, 2];
  const [lambda, beta0, P0] = [0.8, 1.5, 4];
  let a = beta0 / P0;
  let b = 1 / P0;
  for (let i = 0; i < xy.length; i += 2) {
    a = lambda * a + xy[i] * xy[i + 1];
    b = lambda * b + xy[i] ** 2;
  }
  expect(
    run("estimation/recursive-least-squares", xy, { lambda, beta0, P0 }).value,
  ).toBeCloseTo(a / b, 10);
});

test("CUSUM sums keep their signs and ranges", () => {
  expect(run("regimes/page-cusum", y).series!.every((v) => v! >= 0)).toBe(true);
  const sq = run("regimes/cusum-of-squares", y);
  expect(sq.series!.at(-1)).toBeCloseTo(1, 12);
  expect(sq.value!).toBeLessThanOrEqual(1);
});

test("zero denominators and short inputs are undefined", () => {
  expect(run("regimes/recursive-residual-cusum", [2, 2, 2]).value).toBeNull();
  expect(run("regimes/cusum-of-squares", [2, 2, 2]).value).toBeNull();
  expect(run("regimes/monitoring-cusum", [1, 1, 1, 4]).value).toBeNull();
  expect(run("regimes/monitoring-cusum", [1, 2]).value).toBeNull();
  expect(run("regimes/change-point-detection", [4, 4, 4]).value).toBeNull();
  expect(run("regimes/distribution-shift", [1, 2]).value).toBeNull();
  expect(
    run("regimes/structural-break-diagnostics", [1, 1, 1, 1, 1]).value,
  ).toBeNull();
  expect(run("regimes/regime-persistence", [1, 1, 1]).value).toBeNull();
  expect(run("regimes/transition-intensity", [0, 1]).value).toBeNull();
  expect(run("estimation/kalman-filter", []).value).toBeNull();
});

test("smoothing never increases variance and agrees at the last point", () => {
  const f = run("estimation/kalman-filter", y);
  const s = run("estimation/kalman-smoother", y);
  expect(s.series!.at(-1)).toBe(f.series!.at(-1));
  const variances = String(s.vars["smoothed variances"])
    .split(", ")
    .map(Number);
  expect(
    variances.every((v) => v <= Number(f.vars["filtered variance"]) + 1e-4),
  ).toBe(true);
});
