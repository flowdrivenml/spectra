// Spatial and liquidity demonstrations: examples and invariants.
import { expect, test } from "@playwright/test";
import { demos } from "../lib/features/demos/spatial";
import type { Demo, Params, StreamDemo } from "../lib/features/types";
import type { MarketEvent } from "../lib/sampling/types";
import { stream } from "../data/market";

const get = (id: string): Demo => demos.find((d) => d.id === id)!;
const close = (actual: (number | null)[], expected: (number | null)[]) => {
  expect(actual.length).toBe(expected.length);
  expected.forEach((v, i) => {
    if (v === null) expect(actual[i]).toBeNull();
    else expect(actual[i]).toBeCloseTo(v, 9);
  });
};
const run = (demo: StreamDemo, events: MarketEvent[], params: Params) => {
  let state = demo.init(params);
  return events.map((event) => {
    const before = JSON.stringify(state);
    const result = demo.step(state, event, params);
    expect(JSON.stringify(state)).toBe(before);
    state = result.state;
    return result.value;
  });
};

test("every example reproduces", () => {
  expect(new Set(demos.map((d) => d.id)).size).toBe(demos.length);
  for (const d of demos) {
    if (d.kind === "spatial") {
      const { profile, params, value } = d.example;
      close([d.compute(profile, params).value], [value]);
    } else if (d.kind === "stream")
      close(run(d, d.example.events, d.example.params), d.example.values);
  }
});

test("stream demonstrations are prefix invariant and finite", () => {
  const events = stream("mixed", 80);
  for (const d of demos)
    if (d.kind === "stream") {
      const params = { ...d.example.params, price: 1000 };
      const full = run(d, events, params);
      close(run(d, events.slice(0, 120), params), full.slice(0, 120));
      for (const v of full) expect(v === null || Number.isFinite(v)).toBe(true);
    }
});

test("bounds and empty books", () => {
  for (const d of demos)
    if (d.kind === "spatial") {
      const empty = d.compute(
        { levels: [], close: 100 },
        d.example.params,
      ).value;
      expect(empty === null || empty === 0).toBe(true);
    }
  const events = stream("mixed", 200);
  const within = (id: string, params: Params, lo: number, hi: number) => {
    const d = get(id) as StreamDemo;
    for (const v of run(d, events, { ...d.example.params, ...params }))
      if (v !== null) {
        expect(v).toBeGreaterThanOrEqual(lo - 1e-9);
        expect(v).toBeLessThanOrEqual(hi + 1e-9);
      }
  };
  within("spatial/level-occupancy", { price: 1000 }, 0, 1);
  within("liquidity/liquidity-replenishment", { price: 1000 }, 0, 1);
  within("liquidity/absorption-state", { price: 1000, output: 2 }, 0, 1);
  within("liquidity/absorption-state", { price: 1000, output: 1 }, 0, 1);
});

test("documented variants", () => {
  const variant = (id: string, params: Params) => {
    const d = get(id) as StreamDemo;
    return run(d, d.example.events, { ...d.example.params, ...params });
  };
  close(variant("liquidity/liquidity-provision-withdrawal", { output: 3 }), [
    null,
    0,
    null,
    -5,
    -1,
  ]);
  close(variant("liquidity/flow-absorption-intensity", { variant: 0 }), [
    null,
    2.5,
    2.5,
  ]);
  close(variant("liquidity/spread-state", { variant: 0 }), [1, 3, 2]);
  close(variant("spatial/spread-by-price", { variant: 0 }), [1, 1.5]);
  close(
    variant("spatial/reprojection", { method: 1 }),
    [0, 10, 10, 10, 10, 10],
  );
  close(
    variant("spatial/cumulative-liquidity-history", { venue: 0 }),
    [0, 0, 0, 0, 0, 0, 0, 0, 0],
  );
  close(
    variant("liquidity/liquidity-retention", { output: 1 }),
    [0, 0.6, 0.6, 0.6],
  );
});

test("stickiness, gaps and thresholds", () => {
  const flow = get("liquidity/flow-absorption-intensity") as StreamDemo;
  const book = (t: number, ask: number): MarketEvent => ({
    kind: "book",
    t,
    venue: "A",
    bids: [[99, 20]],
    asks: [[ask, 20]],
  });
  const hit = (t: number, price: number): MarketEvent => ({
    kind: "trade",
    t,
    side: 1,
    price,
    qty: 5,
  });
  // The hit quote moves one tick between two scored buys: S = 1/2.
  close(
    run(
      flow,
      [book(0, 101), hit(0, 101), book(0, 102), hit(0, 102)],
      flow.example.params,
    ),
    [null, 5, null, 5],
  );
  const twd = get("spatial/time-weighted-depth") as StreamDemo;
  close(
    run(
      twd,
      [
        book(0, 101),
        book(100, 101),
        { kind: "gap", t: 150 },
        book(1000, 101),
        book(1100, 101),
      ],
      {},
    ),
    [null, 20, 20, 20, 20],
  );
  const state = get("liquidity/absorption-state") as StreamDemo;
  for (const v of run(state, state.example.events, {
    ...state.example.params,
    theta: 20,
    output: 2,
  }))
    expect(v).toBeNull();
});
