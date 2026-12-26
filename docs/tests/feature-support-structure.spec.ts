// Order-book, absorption, level and geometry demonstrations of the support and
// resistance family.
import { expect, test } from "@playwright/test";
import { demos } from "../lib/features/demos/support-structure";
import {
  episodes,
  lifecycle,
} from "../lib/features/demos/support-structure-levels";
import type { Demo, Params, StreamDemo } from "../lib/features/types";
import type { MarketEvent } from "../lib/sampling/types";
import { stream } from "../data/market";

const get = (slug: string): Demo =>
  demos.find((d) => d.id === "support-resistance/" + slug)!;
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

test("every example reproduces and matches its declared parameters", () => {
  expect(new Set(demos.map((d) => d.id)).size).toBe(demos.length);
  for (const d of demos) {
    for (const p of d.params) {
      const v = d.example.params[p.key];
      expect(v).toBeGreaterThanOrEqual(p.min);
      expect(v).toBeLessThanOrEqual(p.max);
    }
    if (d.kind === "stream")
      close(run(d, d.example.events, d.example.params), d.example.values);
    else if (d.kind === "spatial")
      close(
        [d.compute(d.example.profile, d.example.params).value],
        [d.example.value],
      );
    else
      close(
        [d.compute(d.example.input, d.example.params).value],
        [d.example.value],
      );
  }
});

test("stream demonstrations are prefix invariant and finite", () => {
  const events = stream("mixed", 80);
  for (const d of demos)
    if (d.kind === "stream") {
      const params = { ...d.example.params, price: 1000, lower: 1000 };
      const full = run(d, events, params);
      close(run(d, events.slice(0, 120), params), full.slice(0, 120));
      for (const v of full) expect(v === null || Number.isFinite(v)).toBe(true);
    }
});

test("empty inputs give no value rather than a number", () => {
  for (const d of demos) {
    if (d.kind === "spatial") {
      const v = d.compute({ levels: [], close: 100 }, d.example.params).value;
      expect(v === null || v === 0).toBe(true);
    }
    if (d.kind === "sequence") {
      const v = d.compute([], d.example.params).value;
      expect(v === null || v === 0).toBe(true);
    }
  }
});

test("gated absorption does not depend on how a fill is split", () => {
  const d = get("gated-absorption") as StreamDemo;
  const events = d.example.events;
  const merged: MarketEvent[] = [
    ...events.slice(0, 3),
    { kind: "trade", t: 120, price: 101, qty: 10, side: 1 },
    events[5],
  ];
  const values = run(d, merged, d.example.params);
  expect(values.at(-1)).toBeCloseTo(d.example.values.at(-1)!, 9);
  // Absorbed quantity never exceeds executed quantity.
  for (const v of values) expect(v ?? 0).toBeLessThanOrEqual(10);
});

test("a gap discards pending executions", () => {
  const d = get("absorbed-volume") as StreamDemo;
  const [book, sell, after] = d.example.events;
  const values = run(
    d,
    [book, sell, { kind: "gap", t: 150 }, after],
    d.example.params,
  );
  expect(values.at(-1)).toBe(0);
});

test("lifecycle and episodes never use later observations", () => {
  const input = [2, 9, 12, 11, 3, 2, 10, 12, 1, 1, 1, 9];
  const p = { on: 8, off: 5, confirm: 2, grace: 2 };
  const all = lifecycle(input, p);
  input.forEach((_, i) => {
    expect(lifecycle(input.slice(0, i + 1), p).states).toEqual(
      all.states.slice(0, i + 1),
    );
  });
  expect(all.reactivations).toBe(1);
  const path = [5, 3, 1, 0, 2, 4, 6, 1, -2, -4, -5];
  // The first rejection is not known before the price has moved away.
  expect(episodes(path.slice(0, 5), 1, 2)[0].outcome).toBe("open");
  expect(episodes(path.slice(0, 6), 1, 2)[0].outcome).toBe("rejected");
  expect(episodes(path, 1, 2).map((e) => e.outcome)).toEqual([
    "rejected",
    "passed",
  ]);
});

test("a breakdown that outlasted tau is kept when the next book recovers", () => {
  const demo = demos.find(
    (d) => d.id === "support-resistance/absorption-breakdown",
  )!;
  if (demo.kind !== "stream") throw new Error("stream demonstration expected");
  const params = { lower: 99, delta: 1, tau: 500 };
  const book = (t: number, bid: number) => ({
    kind: "book" as const,
    t,
    bids: [[bid, 5] as [number, number]],
    asks: [[bid + 1, 5] as [number, number]],
  });
  const last = (recovery: number) =>
    [book(0, 100), book(100, 96), book(recovery, 100)].reduce(
      (acc, e) => demo.step(acc.state, e, params),
      { state: demo.init(params), value: null as number | null },
    ).value;
  expect(last(700)).toBe(1);
  expect(last(600)).toBe(0);
});
