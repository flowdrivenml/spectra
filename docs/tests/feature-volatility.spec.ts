import { expect, test } from "@playwright/test";
import { demos } from "../lib/features/demos/volatility";
import * as c from "../lib/features/demos/volatility-calc";
import type { SequenceDemo, StreamDemo } from "../lib/features/types";

const close = (a: number | null, b: number | null) => {
  if (b === null || a === null) return expect(a).toBe(b);
  expect(Math.abs(a - b)).toBeLessThanOrEqual(1e-4 * Math.max(1, Math.abs(b)));
};

const sequences = demos.filter((d): d is SequenceDemo => d.kind === "sequence");
const streams = demos.filter((d): d is StreamDemo => d.kind === "stream");

const run = (
  d: StreamDemo,
  events = d.example.events,
  p = d.example.params,
) => {
  let state = d.init(p);
  return events.map((e) => {
    const out = d.step(state, e, p);
    state = out.state;
    return out.value;
  });
};

test("ids are unique", () => {
  expect(new Set(demos.map((d) => d.id)).size).toBe(demos.length);
});

for (const d of sequences)
  test(`${d.id} reproduces its example`, () => {
    close(d.compute(d.example.input, d.example.params).value, d.example.value);
  });

for (const d of streams) {
  test(`${d.id} reproduces its example and is prefix invariant`, () => {
    const all = run(d);
    all.forEach((v, i) => close(v, d.example.values[i]));
    expect(run(d, d.example.events.slice(0, 2))).toEqual(all.slice(0, 2));
  });
  test(`${d.id} does not form a return across a gap`, () => {
    const [a, b, , e] = d.example.events;
    const out = run(d, [a, b, { kind: "gap", t: 2000 }, e]);
    expect(out[3]).toBe(out[1]);
  });
}

test("empty and zero-denominator inputs are undefined, never NaN", () => {
  for (const d of sequences) {
    for (const input of [[], [0], [0, 0, 0, 0]]) {
      const v = d.compute(input, d.example.params).value;
      expect(v === null || Number.isFinite(v), d.id).toBe(true);
    }
  }
});

const sample = [2, -2, 10, -2, 0, 3, -7, 1];

test("jump decomposition identities", () => {
  for (const scale of [1, 1.5]) {
    for (let n = 2; n <= sample.length; n++) {
      const x = c.jumpParts(sample.slice(0, n), scale);
      expect(x.j).toBeGreaterThanOrEqual(0);
      expect(x.j! + x.cont!).toBeCloseTo(x.rv);
      expect(x.cont!).toBeCloseTo(Math.min(x.rv, scale * x.bv!));
      if (x.j! > 0) expect(x.j! / x.cont!).toBeCloseTo(x.j! / x.bv! / scale);
    }
  }
});

test("semivariances add to realized variance", () => {
  expect(c.downside(sample) + c.upside(sample)).toBe(
    c.realizedVariance(sample),
  );
});

test("zeros between moves drive bipower variation to zero", () => {
  expect(c.bipower([0, 5, 0, -5, 0])).toBe(0);
});

test("ranks stay within their stated bounds", () => {
  for (let w = 2; w <= 6; w++)
    for (const q of c.rankSeries(sample, w))
      if (q !== null) {
        expect(q).toBeGreaterThanOrEqual(1 / w);
        expect(q).toBeLessThanOrEqual(1);
      }
  expect(c.rank([7, 7, 7], 3, 0)).toBe(1);
  expect(c.rank([7, 7, 7], 3, 1)).toBe(0.5);
  expect(c.rank([7, 7, 7, 7], 3, 2)).toBe(0);
});

test("series outputs are prefix invariant", () => {
  for (const d of sequences) {
    const full = d.compute(d.example.input, d.example.params).series;
    if (!full) continue;
    const head = d.example.input.slice(0, -1);
    const partial = d.compute(head, d.example.params).series;
    if (partial) expect(partial, d.id).toEqual(full.slice(0, partial.length));
  }
});
