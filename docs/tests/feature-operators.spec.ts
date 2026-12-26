import { expect, test } from "@playwright/test";
import { demos } from "../lib/features/demos/operators";
import type { Params, StreamDemo } from "../lib/features/types";
import type { MarketEvent } from "../lib/sampling/types";

function run(demo: StreamDemo, events: MarketEvent[], params: Params) {
  let state = demo.init(params);
  return events.map((event) => {
    const before = JSON.stringify(state);
    const step = demo.step(state, event, params);
    expect(JSON.stringify(state), demo.id + " mutates state").toBe(before);
    state = step.state;
    return step.value;
  });
}
function same(got: (number | null)[], want: (number | null)[], id: string) {
  expect(got.length, id).toBe(want.length);
  got.forEach((v, i) => {
    if (want[i] === null) expect(v, id + " at " + i).toBeNull();
    else expect(v!, id + " at " + i).toBeCloseTo(want[i]!, 9);
  });
}
const get = (id: string) => {
  const demo = demos.find((d) => d.id === id);
  if (!demo) throw Error("missing " + id);
  return demo;
};
const compute = (slug: string, input: number[], params: Params) => {
  const demo = get("operators/" + slug);
  if (demo.kind !== "sequence") throw Error(slug);
  return demo.compute(input, params);
};

test("every example reproduces and is prefix invariant", () => {
  expect(new Set(demos.map((d) => d.id)).size).toBe(demos.length);
  for (const demo of demos) {
    if (demo.kind === "sequence") {
      const { input, params, value } = demo.example;
      const full = demo.compute(input, params);
      same([full.value], [value], demo.id);
      const size = input.length / full.series!.length;
      full.series!.forEach((v, i) => {
        const prefix = demo.compute(input.slice(0, (i + 1) * size), params);
        same([prefix.value], [v], demo.id);
      });
    } else if (demo.kind === "stream") {
      const { events, params, values } = demo.example;
      same(run(demo, events, params), values, demo.id);
      for (let n = 1; n <= events.length; n++)
        same(
          run(demo, events.slice(0, n), params),
          values.slice(0, n),
          demo.id,
        );
    }
  }
});

test("all 29 operators have a demonstration", () => {
  expect(demos.filter((d) => d.id.startsWith("operators/"))).toHaveLength(29);
});

test("zero denominators and degenerate windows are undefined", () => {
  expect(compute("ratio", [1, 0], {}).value).toBeNull();
  for (const mode of [1, 2])
    expect(
      compute("normalization", [3, 3, 3], { W: 3, mode }).value,
    ).toBeNull();
  expect(compute("normalization", [0, 0], { W: 2, mode: 3 }).value).toBeNull();
  expect(compute("regression", [1, 2, 1, 3], {}).value).toBeNull();
  expect(compute("correlation", [1, 2, 2, 2], {}).value).toBeNull();
  expect(compute("distance", [0, 1, 0, 1], { metric: 3 }).value).toBeNull();
  expect(compute("log-transform", [0], { mode: 1 }).value).toBeNull();
});

test("operator identities and bounds", () => {
  const xs = [5, -3, 0, 8, -8, 2, 2];
  const h = { h: 3, seed: 1 };
  const signed = compute("ewma", xs, h).value!;
  const magnitude = compute("ewma", xs.map(Math.abs), h).value!;
  expect(Math.abs(signed)).toBeLessThan(magnitude);
  const variance = compute("rolling-moments", xs, { W: 7, ddof: 0 }).value!;
  expect(variance).toBeGreaterThanOrEqual(0);
  const entropy = compute("entropy-estimator", [1, 2, 3, 4], { mm: 0 }).value!;
  expect(entropy).toBeCloseTo(2, 12);
  expect(compute("cosine-transform", [1, 2, 3, 4], { k: 0 }).value).toBe(10);
  expect(compute("cosine-transform", [3, 3, 3], { k: 1 }).value).toBeCloseTo(0);
  // Recursive and batch least squares agree when nothing is forgotten and the
  // prior is weak.
  const rls = compute("recursive-least-squares", [1, 2, 2, 3, 3, 5], {
    lambda: 1,
    p0: 1e6,
  }).value!;
  expect(rls).toBeCloseTo(23 / 14, 4);
});

test("time EWMA interpolation choices differ at equal timestamps", () => {
  const demo = get("operators/time-ewma") as StreamDemo;
  same(
    run(demo, demo.example.events, { h: 1000, hold: 2 }),
    [100, 100, 100, 104],
    "previous hold",
  );
});

test("a later event never changes an emitted temporal value", () => {
  const demo = get("foundations/temporal-semantics") as StreamDemo;
  const { events, params, values } = demo.example;
  const extended = [...events, { ...events[0], t: 300 }];
  same(run(demo, extended, params).slice(0, -1), values, demo.id);
});
