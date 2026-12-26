import { expect, test } from "@playwright/test";
import { demos } from "../lib/features/demos/information";
import {
  apen,
  forwardMatch,
  lz76,
  lzMatchSeries,
  sampenCounts,
} from "../lib/features/demos/information-entropy";
import {
  acf,
  pacf,
  runsCounts,
  runsMoments,
} from "../lib/features/demos/information-statistics";
import type { SequenceDemo, StreamDemo } from "../lib/features/types";
import type { MarketEvent } from "../lib/sampling/types";

const sequences = demos.filter((d): d is SequenceDemo => d.kind === "sequence");
const streams = demos.filter((d): d is StreamDemo => d.kind === "stream");
const get = (id: string) => sequences.find((d) => d.id === id)!;
const near = (actual: number | null, expected: number | null) => {
  if (expected === null) expect(actual).toBeNull();
  else expect(actual).toBeCloseTo(expected, 10);
};

// Deterministic generator for randomized invariants.
function random(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };
}
const draws = (seed: number, n: number, k: number) => {
  const next = random(seed);
  return Array.from({ length: n }, () => Math.floor(next() * k));
};

function play(demo: StreamDemo, events: MarketEvent[], params = {}) {
  const p = { ...demo.example.params, ...params };
  let state = demo.init(p);
  return events.map((e) => {
    const r = demo.step(state, e, p);
    state = r.state;
    return r.value;
  });
}
const trades = (sides: number[]): MarketEvent[] =>
  sides.map((s, t) => ({
    kind: "trade",
    t,
    price: 100,
    qty: 1,
    side: s as 1 | -1 | 0,
  }));

test("demo ids are unique", () => {
  expect(new Set(demos.map((d) => d.id)).size).toBe(demos.length);
});

for (const demo of sequences)
  test(`example: ${demo.id}`, () => {
    const { input, params, value } = demo.example;
    near(demo.compute(input, params).value, value);
    for (const spec of demo.params)
      expect(spec.default).toBeGreaterThanOrEqual(spec.min);
    // Empty and constant input must not produce NaN.
    for (const bad of [[], [0, 0, 0, 0, 0, 0], [1]]) {
      const v = demo.compute(bad, params).value;
      expect(v === null || Number.isFinite(v)).toBe(true);
    }
  });

for (const demo of streams) {
  test(`example: ${demo.id}`, () => {
    play(demo, demo.example.events).forEach((v, i) =>
      near(v, demo.example.values[i]),
    );
  });
  test(`prefix invariance: ${demo.id}`, () => {
    const events = trades(draws(3, 60, 3).map((v) => v - 1));
    const all = play(demo, events);
    expect(play(demo, events.slice(0, 25))).toEqual(all.slice(0, 25));
  });
}

test("information identities and bounds on random pairs", () => {
  for (let seed = 1; seed <= 20; seed++) {
    const input = draws(seed, 80, 3);
    const at = (id: string) =>
      get("information/" + id).compute(input, {}).value!;
    const joint = get("information/joint-entropy").compute(input, {});
    expect(at("mutual-information")).toBeGreaterThanOrEqual(0);
    expect(at("conditional-entropy")).toBeGreaterThanOrEqual(-1e-12);
    expect(at("conditional-entropy")).toBeLessThanOrEqual(
      (joint.vars.H_Y as number) + 1e-12,
    );
    expect(at("joint-entropy")).toBeLessThanOrEqual(2 * Math.log2(3) + 1e-12);
    expect(at("transfer-entropy")).toBeGreaterThanOrEqual(0);
    const counts = draws(seed, 8, 9);
    const js = get("information/js-divergence").compute(counts, {
      pseudo: 0.5,
    }).value!;
    expect(js).toBeGreaterThanOrEqual(-1e-12);
    expect(js).toBeLessThanOrEqual(1);
    expect(
      get("information/kl-divergence").compute(counts, { pseudo: 0.5 }).value!,
    ).toBeGreaterThanOrEqual(-1e-12);
  }
});

test("infinite KL divergence is reported, not returned as a number", () => {
  const d = get("information/kl-divergence");
  expect(d.compute([1, 1, 2, 0], { pseudo: 0 }).value).toBeNull();
});

test("LZ76 exhaustive-history parsing", () => {
  expect(lz76([0, 0, 0, 1, 1, 0, 1, 0])).toEqual(["0", "0 0 1", "1 0", "1 0"]);
  expect(lz76([0, 0, 0, 0])).toHaveLength(2);
  // Worked example of Lempel and Ziv (1976).
  const s = [..."0001101001000101"].map(Number);
  expect(lz76(s).map((p) => p.replaceAll(" ", ""))).toEqual([
    "0",
    "001",
    "10",
    "100",
    "1000",
    "101",
  ]);
});

test("match-length estimate never uses symbols after its emission index", () => {
  const input = draws(7, 120, 2);
  const n = 8;
  const full = lzMatchSeries(input, n).series;
  for (const cut of [20, 47, 90])
    expect(lzMatchSeries(input.slice(0, cut), n).series).toEqual(
      full.slice(0, cut),
    );
});

test("match resolution times are non-decreasing and lengths bounded", () => {
  const input = draws(9, 200, 3);
  let previous = 0;
  for (let i = 6; i < input.length; i++) {
    const m = forwardMatch(input, i, 6);
    expect(m.L).toBeGreaterThanOrEqual(1);
    expect(m.L).toBeLessThanOrEqual(7);
    if (m.resolved === null) continue;
    expect(m.resolved).toBeGreaterThanOrEqual(previous);
    previous = m.resolved;
  }
});

test("approximate and sample entropy of a constant series are zero", () => {
  const x = [4, 4, 4, 4, 4, 4];
  const a = apen(x, 2, 0);
  expect(a.phiM - a.phiM1).toBeCloseTo(0, 12);
  const c = sampenCounts(x, 2, 0);
  expect(c.A).toBe(c.B);
});

test("autocorrelation bounded, lag one equals first partial", () => {
  const x = draws(5, 50, 10);
  for (let k = 1; k < 10; k++)
    expect(Math.abs(acf(x, k)!)).toBeLessThanOrEqual(1);
  expect(pacf(x, 1)![0]).toBeCloseTo(acf(x, 1)!, 12);
});

test("previous-window z-score is unbounded, in-window one is bounded", () => {
  const z = get("statistics/z-score");
  const value = z.compute([1, 2, 3, 1000], { window: 3, ddof: 1 }).value!;
  expect(value).toBeGreaterThan((3 - 1) / Math.sqrt(3));
});

test("runs moments match exhaustive enumeration", () => {
  const n1 = 4;
  const n2 = 3;
  const runs: number[] = [];
  for (let mask = 0; mask < 1 << 7; mask++) {
    const s = Array.from({ length: 7 }, (_, i) => (mask & (1 << i) ? 1 : -1));
    const c = runsCounts(s);
    if (c.n1 === n1 && c.n2 === n2) runs.push(c.runs);
  }
  const mean = runs.reduce((a, b) => a + b, 0) / runs.length;
  const variance = runs.reduce((a, b) => a + (b - mean) ** 2, 0) / runs.length;
  const m = runsMoments(n1, n2)!;
  expect(m.expected).toBeCloseTo(mean, 12);
  expect(m.variance).toBeCloseTo(variance, 12);
});

test("EWMA runs score: classical variance is too large by about two", () => {
  const demo = streams.find((d) => d.id === "statistics/ewma-runs-z")!;
  const events = trades(draws(11, 40000, 2).map((v) => (v ? 1 : -1)));
  const spread = (calibrate: number) => {
    const z = play(demo, events, { halfLife: 50, minMass: 5, calibrate })
      .slice(1000)
      .filter((v): v is number => v !== null);
    const mean = z.reduce((a, b) => a + b, 0) / z.length;
    return Math.sqrt(z.reduce((a, b) => a + (b - mean) ** 2, 0) / z.length);
  };
  expect(spread(0)).toBeGreaterThan(0.64);
  expect(spread(0)).toBeLessThan(0.78);
  expect(spread(1)).toBeGreaterThan(0.9);
  expect(spread(1)).toBeLessThan(1.1);
});
