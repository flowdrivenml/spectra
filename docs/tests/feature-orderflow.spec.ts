import { expect, test } from "@playwright/test";
import { demos } from "../lib/features/demos/orderflow";
import {
  draftCorrelation,
  exhaustion,
  lagCorrelation,
} from "../lib/features/demos/orderflow-flow";
import { books, tape } from "../lib/features/demos/orderflow-common";
import type { Demo, StreamDemo } from "../lib/features/types";

const close = (a: number | null, b: number | null, label: string) => {
  if (b === null || a === null) expect(a, label).toBe(b);
  else expect(a, label).toBeCloseTo(b, 9);
};

const run = (
  d: StreamDemo,
  events = d.example.events,
  params = d.example.params,
) => {
  let state = d.init(params);
  return events.map((e) => {
    const before = JSON.stringify(state);
    const out = d.step(state, e, params);
    expect(JSON.stringify(state), `${d.id} mutated state`).toBe(before);
    state = out.state;
    return out.value;
  });
};

const get = (id: string) => demos.find((d) => d.id === id) as Demo;

test("demonstration ids are unique", () => {
  expect(new Set(demos.map((d) => d.id)).size).toBe(demos.length);
});

for (const d of demos) {
  test(`${d.id} reproduces its example`, () => {
    if (d.kind === "stream") {
      const values = run(d);
      expect(values).toHaveLength(d.example.values.length);
      values.forEach((v, i) =>
        close(v, d.example.values[i], `${d.id} event ${i}`),
      );
    } else if (d.kind === "sequence") {
      close(
        d.compute(d.example.input, d.example.params).value,
        d.example.value,
        d.id,
      );
      expect(
        d.compute([], d.example.params).value,
        `${d.id} empty input`,
      ).toBeNull();
    }
  });
}

test("stream demonstrations are prefix invariant", () => {
  for (const d of demos) {
    if (d.kind !== "stream") continue;
    const full = run(d);
    for (let n = 1; n < d.example.events.length; n++)
      expect(run(d, d.example.events.slice(0, n))).toEqual(full.slice(0, n));
  }
});

test("volume identities hold on every prefix", () => {
  const series = (id: string) => run(get(id) as StreamDemo, tape);
  const B = series("order-flow/buy-volume");
  const S = series("order-flow/sell-volume");
  const delta = series("order-flow/volume-delta");
  const abs = series("order-flow/absolute-volume-delta");
  const ratio = series("order-flow/normalized-trade-imbalance");
  B.forEach((b, i) => {
    if (b === null) return;
    const s = S[i] as number;
    expect(delta[i]).toBe(b - s);
    expect(abs[i]).toBe(b + s - 2 * Math.min(b, s));
    if (b + s > 0) expect(Math.abs(ratio[i] as number)).toBeLessThanOrEqual(1);
  });
});

test("a ratio with no classified volume is undefined", () => {
  const d = get("order-flow/normalized-trade-imbalance") as StreamDemo;
  expect(run(d, [{ kind: "trade", t: 0, price: 1, qty: 3, side: 0 }])).toEqual([
    null,
  ]);
});

test("no flow is measured across a gap or an invalid book", () => {
  const d = get("order-flow/order-flow-imbalance") as StreamDemo;
  expect(run(d, books)[4]).toBeNull();
  const crossed = {
    kind: "book" as const,
    t: 1,
    bids: [[5, 1]] as [number, number][],
    asks: [[5, 1]] as [number, number][],
  };
  expect(run(d, [books[0], crossed, books[1]])).toEqual([null, null, null]);
});

test("exhaustion is symmetric in the side of the pressure and bounded", () => {
  for (const [a, b] of [
    [8, 2],
    [8, -8],
    [2, 8],
    [3, 0],
  ]) {
    const buy = exhaustion(a, b);
    const sell = exhaustion(-a, -b);
    expect(sell.contraction).toBe(buy.contraction);
    expect(sell.reversal).toBe(buy.reversal);
    expect(buy.contraction).toBeGreaterThanOrEqual(0);
    expect(buy.contraction).toBeLessThanOrEqual(1);
  }
  // The original expression exceeds 1 on a reversal and is one-sided.
  expect(exhaustion(8, -8).original).toBe(2);
  expect(exhaustion(-8, -2).original).toBe(0);
  expect(exhaustion(-2, -8).original).toBe(3);
});

test("paired estimator stays in [-1, 1]; the original recursion does not", () => {
  const constant = Array(200).fill(1);
  expect(lagCorrelation(constant, 12, 4)).toBeNull();
  expect(draftCorrelation(constant.slice(0, 40), 12, 4)).toBeCloseTo(-6, 0);
  const x = [1, 1, -1, 1, -1, -1, 1, 1, 1, -1, 1, -1];
  for (const k of [1, 2, 5]) {
    const r = lagCorrelation(x, k, 3) as number;
    expect(Math.abs(r)).toBeLessThanOrEqual(1);
  }
});

test("a state of exactly zero has dropped fully from its episode peak", () => {
  const d = get("order-flow/flow-exhaustion");
  if (d.kind !== "sequence") throw new Error(d.id);
  expect(d.compute([-8, 4], { h: 1 }).vars["drop from episode peak"]).toBe(1);
});
