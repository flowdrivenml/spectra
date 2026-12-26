import { expect, test } from "@playwright/test";
import { demos, rls, slope } from "../lib/features/demos/impact";
import { fill, normalCdf } from "../lib/features/demos/toxicity";
import type { Demo, Params, StreamDemo } from "../lib/features/types";
import { stream } from "../data/market";
import type { MarketEvent } from "../lib/sampling/types";

const close = (got: number | null, want: number | null) => {
  if (want === null) expect(got).toBeNull();
  else expect(got).toBeCloseTo(want, 9);
};
const run = (d: StreamDemo, events: MarketEvent[], p: Params) => {
  let state = d.init(p);
  return events.map((e) => {
    const before = JSON.stringify(state);
    const out = d.step(state, e, p);
    expect(JSON.stringify(state)).toBe(before);
    state = out.state;
    return out.value;
  });
};
const get = (id: string) => demos.find((d) => d.id === id) as Demo;
const defaults = (d: Demo) =>
  Object.fromEntries(d.params.map((p) => [p.key, p.default]));

for (const d of demos)
  test(`${d.id} reproduces its example`, () => {
    if (d.kind === "stream") {
      const got = run(d, d.example.events, d.example.params);
      expect(got).toHaveLength(d.example.values.length);
      got.forEach((v, i) => close(v, d.example.values[i]));
    } else if (d.kind === "sequence")
      close(
        d.compute(d.example.input, d.example.params).value,
        d.example.value,
      );
  });

test("streams are prefix invariant and finite", () => {
  const events = stream("gap", 120);
  for (const d of demos)
    if (d.kind === "stream") {
      const all = run(d, events, defaults(d));
      expect(run(d, events.slice(0, 200), defaults(d))).toEqual(
        all.slice(0, 200),
      );
      for (const v of all)
        if (v !== null) expect(Number.isFinite(v)).toBe(true);
      if (
        d.id.startsWith("toxicity/") &&
        d.id !== "toxicity/adverse-selection-markout"
      )
        for (const v of all)
          if (v !== null) expect(v >= 0 && v <= 1 + 1e-12).toBe(true);
    }
});

test("zero denominators give no value", () => {
  expect(
    slope(
      [
        [0, 1],
        [0, 2],
      ],
      false,
    ),
  ).toBeNull();
  expect(
    slope(
      [
        [0.1, 1],
        [0.1, 2],
        [0.1, 3],
      ],
      true,
    ),
  ).toBeNull();
  for (const d of demos)
    if (d.kind === "sequence")
      expect(d.compute([], defaults(d)).value).toBeNull();
});

test("recursive least squares equals the weighted ridge solution", () => {
  const data = [
    [3, 1],
    [-2, -1],
    [5, 1],
    [1, 4],
  ];
  const rho = 0.8,
    gamma = 2;
  let s = { beta: [0], P: [[gamma]] },
    J = 1 / gamma,
    b = 0;
  for (const [x, y] of data) {
    s = rls(s, [x], y, rho);
    J = rho * J + x * x;
    b = rho * b + x * y;
    expect(s.beta[0]).toBeCloseTo(b / J, 12);
    expect(s.P[0][0]).toBeCloseTo(1 / J, 12);
  }
});

test("buckets conserve volume and do not depend on how trades are split", () => {
  const empty = { buy: 0, sell: 0, done: [] as [number, number][] };
  const whole = [13, -8, 27].reduce((s, q) => fill(s, q, 10), empty);
  const parts = [6, 7, -3, -5, 20, 7].reduce((s, q) => fill(s, q, 10), empty);
  expect(parts).toEqual(whole);
  expect(whole.done.length * 10 + whole.buy + whole.sell).toBe(48);
});

test("volume decay is split invariant, trade decay is not", () => {
  const at = (id: string, qtys: number[]) => {
    const d = get(id) as StreamDemo;
    const events = qtys.map((q, t): MarketEvent => ({
      kind: "trade",
      t,
      price: 1,
      qty: Math.abs(q),
      side: q > 0 ? 1 : -1,
    }));
    return run(d, events, defaults(d)).at(-1) as number;
  };
  expect(at("toxicity/volume-decayed-imbalance", [8, -3, -3])).toBeCloseTo(
    at("toxicity/volume-decayed-imbalance", [8, -6]),
    12,
  );
  expect(at("toxicity/trade-decayed-imbalance", [8, -3, -3])).not.toBeCloseTo(
    at("toxicity/trade-decayed-imbalance", [8, -6]),
    6,
  );
});

test("normal CDF", () => {
  expect(normalCdf(0)).toBe(0.5);
  expect(normalCdf(1)).toBeCloseTo(0.8413447, 6);
  expect(normalCdf(-1) + normalCdf(1)).toBeCloseTo(1, 12);
});

test("PIN posterior matches an independent evaluation", () => {
  const d = get("toxicity/pin");
  if (d.kind !== "sequence") throw new Error("kind");
  expect(d.compute([20, 10], d.example.params).value).toBeCloseTo(0.940772, 6);
});
