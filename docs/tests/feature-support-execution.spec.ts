// Support and resistance: verification fixtures and demonstration examples.
import { expect, test } from "@playwright/test";
import {
  demos,
  history,
  ladder,
  pointOfControl,
  regional,
  valueArea,
} from "../lib/features/demos/support-execution";
import {
  addTrade,
  advance,
  bucket,
  createMemory,
  markGap,
  prune,
  read,
  rows,
  type SpatialMemory,
  type Trade,
} from "../lib/features/spatial-memory";
import type { Demo, Params, StreamDemo } from "../lib/features/types";
import type { MarketEvent } from "../lib/sampling/types";
import { stream } from "../data/market";

const get = (slug: string): Demo =>
  demos.find((d) => d.id === "support-resistance/" + slug)!;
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
const close = (actual: (number | null)[], expected: (number | null)[]) => {
  expect(actual.length).toBe(expected.length);
  expected.forEach((v, i) => {
    if (v === null) expect(actual[i]).toBeNull();
    else expect(actual[i]).toBeCloseTo(v, 9);
  });
};
const feed = (memory: SpatialMemory, trades: Trade[]) =>
  trades.reduce(addTrade, memory);

/** Reference price 100 at time zero, half-life 60 s. */
const base = () =>
  feed(createMemory(60000), [
    { at: 0, price: 99, qty: 4, side: 1 },
    { at: 0, price: 99, qty: 12, side: -1 },
    { at: 0, price: 101, qty: 9, side: 1 },
    { at: 0, price: 101, qty: 3, side: -1 },
  ]);

test("every example reproduces", () => {
  expect(new Set(demos.map((d) => d.id)).size).toBe(demos.length);
  for (const d of demos) {
    if (d.kind === "stream")
      close(run(d, d.example.events, d.example.params), d.example.values);
    else if (d.kind === "spatial") {
      const { profile, params, value } = d.example;
      close([d.compute(profile, params).value], [value]);
    } else {
      const { input, params, value } = d.example;
      close([d.compute(input, params).value], [value]);
    }
  }
});

test("stream demonstrations are prefix invariant and finite", () => {
  const events = stream("gap", 80);
  for (const d of demos) {
    if (d.kind !== "stream") continue;
    const params = Object.fromEntries(d.params.map((p) => [p.key, p.default]));
    const whole = run(d, events, params);
    close(run(d, events.slice(0, 50), params), whole.slice(0, 50));
    for (const v of whole)
      if (v !== null) expect(Number.isFinite(v), d.id).toBe(true);
  }
});

test("exact half-life, directional separation and price isolation", () => {
  const later = advance(base(), 60000);
  expect(read(later, 99)).toEqual({ price: 99, b: 2, s: 6, u: 0 });
  expect(read(later, 101)).toEqual({ price: 101, b: 4.5, s: 1.5, u: 0 });
  // Lazy: stored cells are untouched by the passage of time.
  expect(later.cells[99]).toEqual({ b: 4, s: 12, u: 0, at: 0 });
});

test("equal timestamps accumulate without double counting", () => {
  const next = feed(advance(base(), 60000), [
    { at: 60000, price: 99, qty: 2, side: -1 },
    { at: 60000, price: 99, qty: 3, side: -1 },
  ]);
  expect(read(next, 99)).toMatchObject({ b: 2, s: 11 });
  expect(read(next, 101)).toMatchObject({ b: 4.5, s: 1.5 });
  // Order within one timestamp does not matter.
  const swapped = feed(advance(base(), 60000), [
    { at: 60000, price: 99, qty: 3, side: -1 },
    { at: 60000, price: 99, qty: 2, side: -1 },
  ]);
  expect(read(swapped, 99)).toEqual(read(next, 99));
  // Total mass equals the decayed sum of the event definition.
  const mass = rows(next).reduce((a, r) => a + r.b + r.s + r.u, 0);
  expect(mass).toBeCloseTo(28 / 2 + 5, 12);
});

test("state persists and the reference only changes the projection", () => {
  const memory = advance(base(), 60000);
  const profile = (reference: number) => ({
    levels: rows(memory).map((r) => ({ price: r.price, buy: r.b, sell: r.s })),
    close: reference,
  });
  const before = JSON.stringify(memory);
  expect(regional(profile(100), (l) => l.sell, -1, 50, null)).toBe(6);
  expect(regional(profile(100), (l) => l.buy, 1, 50, null)).toBe(4.5);
  expect(regional(profile(102), (l) => l.sell, -1, 50, null)).toBe(7.5);
  // A level equal to the reference is on neither side.
  expect(regional(profile(99), (l) => l.sell, -1, 50, null)).toBe(0);
  expect(regional(profile(99), (l) => l.sell, 1, 50, null)).toBe(1.5);
  expect(JSON.stringify(memory)).toBe(before);
});

test("no lookahead: reads cannot precede the stored state", () => {
  const memory = advance(base(), 60000);
  expect(() => read(memory, 99, -1)).toThrow();
  expect(() => advance(memory, 59999)).toThrow();
  expect(() =>
    addTrade(memory, { at: 1, price: 99, qty: 1, side: 1 }),
  ).toThrow();
});

test("empty regions, zero volume and invalid reference", () => {
  const empty = createMemory(60000);
  expect(rows(empty)).toEqual([]);
  expect(read(advance(empty, 5), 99)).toEqual({ price: 99, b: 0, s: 0, u: 0 });
  expect(regional(history, (l) => l.buy, 1, 1, null)).toBe(3);
  expect(regional({ ...history, close: 200 }, (l) => l.buy, 1, 5, null)).toBe(
    0,
  );
  expect(
    regional({ ...history, close: NaN }, (l) => l.buy, 1, 5, null),
  ).toBeNull();
  const nothing = { levels: [], close: 100 };
  expect(ladder(nothing)).toEqual([]);
  expect(pointOfControl([], 100)).toBeNull();
  expect(valueArea([], 100, 0.7)).toBeNull();
  for (const d of demos)
    if (d.kind === "spatial") {
      const v = d.compute(nothing, d.example.params).value;
      expect(v === null || v === 0, d.id).toBe(true);
    }
});

test("missing aggressor side is kept apart", () => {
  const memory = feed(createMemory(null), [
    { at: 0, price: 99, qty: 7, side: 0 },
  ]);
  expect(read(memory, 99)).toEqual({ price: 99, b: 0, s: 0, u: 7 });
  const demo = get("execution-memory") as StreamDemo;
  const step = demo.step(
    demo.init({ h: 60000, level: 99 }),
    { kind: "trade", t: 0, price: 99, qty: 7, side: 0 },
    { h: 60000, level: 99 },
  );
  expect(step.vars).toMatchObject({ U: 7, V: 0, imbalance: null });
});

test("tick size changes: store fine units, project coarse", () => {
  // Prices stored in the finest unit; a coarse regime trades multiples of 5.
  const memory = feed(createMemory(null), [
    { at: 0, price: 500, qty: 1, side: 1 },
    { at: 1, price: 505, qty: 2, side: 1 },
    { at: 2, price: 503, qty: 4, side: 1 },
  ]);
  const coarse = new Map<number, number>();
  for (const r of rows(memory)) {
    const g = bucket(r.price, 0, 5);
    coarse.set(g, (coarse.get(g) ?? 0) + r.b);
  }
  expect([...coarse]).toEqual([
    [100, 5],
    [101, 2],
  ]);
});

test("price-grid boundaries are left closed, including below the origin", () => {
  expect([-6, -5, -1, 0, 4, 5].map((p) => bucket(p, 0, 5))).toEqual([
    -2, -1, -1, 0, 0, 1,
  ]);
});

test("feed gaps keep mass and flag it", () => {
  const memory = markGap(base(), 30000);
  expect(memory.gapAt).toBe(30000);
  expect(read(memory, 99, 60000)).toMatchObject({ b: 2, s: 6 });
});

test("incomplete books give no absorbed value and drop nothing silently", () => {
  const demo = get("absorbed-selling-support") as StreamDemo;
  const events: MarketEvent[] = [
    { kind: "book", t: 0, bids: [[99, 1]], asks: [[101, 1]] },
    { kind: "trade", t: 1, price: 99, qty: 4, side: -1 },
    { kind: "book", t: 2, bids: [[99, 1]], asks: [] },
    { kind: "book", t: 3, bids: [[99, 1]], asks: [[101, 1]] },
  ];
  const values = run(demo, events, { h: 1e12, kappa: 2 });
  expect(values[2]).toBeNull();
  expect(values[3]).toBeCloseTo(4, 6);
  const gapped = [...events.slice(0, 2), { kind: "gap", t: 2 } as const];
  close(run(demo, [...gapped, events[3]], { h: 1e12, kappa: 2 }).slice(2), [
    null,
    0,
  ]);
});

test("repeated interactions at one level add to the same cell", () => {
  let memory = createMemory(1000);
  for (let i = 0; i < 4; i++)
    memory = addTrade(memory, { at: i * 1000, price: 99, qty: 8, side: -1 });
  expect(read(memory, 99).s).toBe(8 + 4 + 2 + 1);
  expect(Object.keys(memory.cells)).toEqual(["99"]);
});

test("extreme horizons stay finite", () => {
  const trades: Trade[] = [{ at: 0, price: 99, qty: 5, side: 1 }];
  expect(read(feed(createMemory(1e-9), trades), 99, 1).b).toBe(0);
  expect(read(feed(createMemory(1e18), trades), 99, 1e6).b).toBeCloseTo(5, 9);
  expect(read(feed(createMemory(null), trades), 99, 1e15).b).toBe(5);
  expect(() => createMemory(0)).toThrow();
  expect(() => createMemory(Infinity)).not.toThrow();
});

test("pruning error is bounded by the reported dropped mass", () => {
  const memory = advance(base(), 120000);
  const all = rows(memory).reduce((a, r) => a + r.b + r.s, 0);
  const { memory: kept, dropped } = prune(memory, 3.5);
  expect(dropped).toBe(3);
  expect(rows(kept).reduce((a, r) => a + r.b + r.s, 0) + dropped).toBe(all);
});

test("profile reductions on the shared snapshot", () => {
  const levels = ladder(history);
  expect(valueArea(levels, 103, 0.7)).toEqual({ low: 99, high: 108, mass: 76 });
  expect(valueArea(levels, 103, 1)).toMatchObject({ low: 97, high: 108 });
  const value = (slug: string, params: Params) => {
    const d = get(slug);
    return d.kind === "spatial" ? d.compute(history, params).value : NaN;
  };
  // Unsigned, original and returning-interest readings of the same map.
  close(
    [1, 2, 3].map((reading) =>
      value("directional-interpretation", { k: 5, reading }),
    ),
    [26 / 30, 0.5, 36 / 50],
  );
});
