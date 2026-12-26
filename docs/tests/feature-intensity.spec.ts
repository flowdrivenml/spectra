import { expect, test } from "@playwright/test";
import { demos } from "../lib/features/demos/intensity";
import type { Demo, Params, StreamDemo } from "../lib/features/types";
import type { MarketEvent } from "../lib/sampling/types";

const close = (
  actual: number | null,
  expected: number | null,
  label: string,
) => {
  if (expected === null) expect(actual, label).toBeNull();
  else expect(actual, label).toBeCloseTo(expected, 9);
};

function run(demo: StreamDemo, events: MarketEvent[], params: Params) {
  let state = demo.init(params);
  return events.map((event) => {
    const before = JSON.stringify(state);
    const out = demo.step(state, event, params);
    expect(JSON.stringify(state), `${demo.id} must not mutate`).toBe(before);
    state = out.state;
    return out.value;
  });
}

const byId = (id: string) => demos.find((d) => d.id === id) as Demo;
const seq = (id: string, input: number[], params: Params = {}) => {
  const demo = byId(id);
  if (demo.kind !== "sequence") throw new Error(id);
  return demo.compute(input, params).value;
};

test("every example reproduces, and streams are prefix invariant", () => {
  expect(new Set(demos.map((d) => d.id)).size).toBe(demos.length);
  for (const demo of demos) {
    if (demo.kind === "sequence") {
      const { input, params, value } = demo.example;
      close(demo.compute(input, params).value, value, demo.id);
    } else if (demo.kind === "stream") {
      const { events, params, values } = demo.example;
      const all = run(demo, events, params);
      all.forEach((v, i) => close(v, values[i], `${demo.id} event ${i}`));
      expect(run(demo, events.slice(0, 2), params)).toEqual(all.slice(0, 2));
      const t = events[events.length - 1].t;
      const restarted = run(
        demo,
        [...events, { kind: "gap", t }, events[0]],
        params,
      );
      expect(restarted[restarted.length - 1]).toEqual(all[0]);
    }
  }
});

test("bounds, limits and undefined cases", () => {
  // The reciprocal-gap increment never exceeds ln 2 / h.
  for (const x of [1e-9, 0.01, 1, 100]) {
    const add = -Math.expm1(-Math.LN2 * x) / x;
    expect(add).toBeLessThanOrEqual(Math.LN2);
  }
  expect(seq("intensity/goh-barabasi-burstiness", [2, 2, 2])).toBeCloseTo(
    -1,
    12,
  );
  expect(seq("intensity/local-variation", [2, 2, 2])).toBe(0);
  expect(seq("intensity/local-variation", [1, 1e12, 1])).toBeCloseTo(3, 9);
  expect(seq("intensity/burstiness", [4], { h: 5 })).toBe(0);
  expect(
    seq("intensity/directional-intensity-imbalance", [0, 0], { h: 1 }),
  ).toBeNull();
  expect(seq("intensity/count-dispersion", [0, 0])).toBeNull();
  expect(seq("execution-patterns/size-concentration", [])).toBeNull();
  expect(
    seq("execution-patterns/trade-size-clustering", [10, 20], { m: 10 }),
  ).toBeNull();
  expect(seq("execution-patterns/phase-entropy", [0, 0])).toBeNull();
  expect(seq("execution-patterns/phase-entropy", [1, 1, 1])).toBeCloseTo(1, 12);
  expect(
    seq("execution-patterns/twap-regularity", [2, 2, 2], { h: 3 }),
  ).toBeCloseTo(1, 6);
  expect(
    seq("execution-patterns/count-autocorrelation", [1, 1, 1], { k: 1 }),
  ).toBeNull();
});

test("one gap has no measurable regularity", () => {
  expect(seq("execution-patterns/twap-regularity", [3], { h: 2 })).toBeNull();
});
