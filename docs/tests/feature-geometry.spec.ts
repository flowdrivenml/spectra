import { expect, test } from "@playwright/test";
import { demos } from "../lib/features/demos/geometry";
import { increment } from "../lib/features/demos/geometry-clocks";
import {
  cosine,
  dtw,
  euclid,
  flux,
  hellinger,
  jsDistance,
  manhattan,
  normalise,
  wasserstein1,
} from "../lib/features/demos/geometry-distances";
import {
  bottleneck,
  measures,
  recurrence,
  sublevel,
} from "../lib/features/demos/geometry-recurrence";
import type { Demo, Params } from "../lib/features/types";

const params = (d: Demo, extra: Params = {}): Params => ({
  ...Object.fromEntries(d.params.map((p) => [p.key, p.default])),
  ...d.example.params,
  ...extra,
});
const close = (got: number | null, want: number | null, label: string) => {
  if (want === null || got === null) expect(got, label).toBe(want);
  else expect(got, label).toBeCloseTo(want, 9);
};
const run = (
  d: Extract<Demo, { kind: "stream" }>,
  events = d.example.events,
) => {
  const p = params(d);
  let state = d.init(p);
  return events.map((e) => {
    const before = JSON.stringify(state);
    const r = d.step(state, e, p);
    expect(JSON.stringify(state), `${d.id} mutates state`).toBe(before);
    state = r.state;
    return r.value;
  });
};

test("demonstration ids are unique", () => {
  expect(new Set(demos.map((d) => d.id)).size).toBe(demos.length);
});

for (const d of demos)
  test(`${d.id} reproduces its example`, () => {
    if (d.kind === "stream")
      run(d).forEach((v, i) => close(v, d.example.values[i], `${d.id} #${i}`));
    else if (d.kind === "sequence")
      close(d.compute(d.example.input, params(d)).value, d.example.value, d.id);
  });

test("stream demonstrations are prefix invariant", () => {
  for (const d of demos)
    if (d.kind === "stream") {
      const all = run(d);
      for (let n = 1; n < d.example.events.length; n++)
        expect(run(d, d.example.events.slice(0, n))).toEqual(all.slice(0, n));
    }
});

test("a gap that names no venue invalidates both legs", () => {
  const d = demos.find((x) => x.id === "cross-market/venue-price-difference")!;
  if (d.kind !== "stream") throw new Error("expected a stream demonstration");
  const [a, b] = d.example.events;
  const values = run(d, [a, b, { kind: "gap", t: 110 }, { ...a, t: 120 }]);
  expect(values.slice(2)).toEqual([null, null]);
});

test("sequence demonstrations tolerate empty and degenerate input", () => {
  for (const d of demos)
    if (d.kind === "sequence")
      for (const input of [[], [0], [0, 0], [0, 0, 0, 0], [5, 5, 5, 5, 5, 5]]) {
        const { value } = d.compute(input, params(d));
        expect(value === null || Number.isFinite(value), d.id).toBe(true);
      }
});

test("clock increments are never negative", () => {
  for (const d of demos)
    if (d.kind === "stream")
      for (const e of d.example.events)
        for (let code = 0; code <= 4; code++)
          expect(increment(code, e)).toBeGreaterThanOrEqual(0);
});

const vectors = [
  [1, 2, 3],
  [4, 0, 1],
  [2, 2, 2],
  [0, 5, 1],
];

test("distance axioms and bounds", () => {
  for (const x of vectors)
    for (const y of vectors) {
      const p = normalise(x)!;
      const q = normalise(y)!;
      for (const d of [euclid, manhattan]) {
        expect(d(x, y)).toBeCloseTo(d(y, x), 12);
        expect(d(x, x)).toBe(0);
      }
      expect(euclid(x, y)).toBeLessThanOrEqual(manhattan(x, y) + 1e-12);
      expect(manhattan(x, y)).toBeLessThanOrEqual(
        Math.sqrt(3) * euclid(x, y) + 1e-12,
      );
      expect(Math.abs(cosine(x, y)!)).toBeLessThanOrEqual(1);
      for (const d of [hellinger, jsDistance]) {
        expect(d(p, q)).toBeGreaterThanOrEqual(0);
        expect(d(p, q)).toBeLessThanOrEqual(1 + 1e-12);
        for (const z of vectors) {
          const r = normalise(z)!;
          expect(d(p, q)).toBeLessThanOrEqual(d(p, r) + d(r, q) + 1e-12);
        }
      }
      // Net centroid displacement never exceeds the transport distance.
      const centroid = (m: number[]) => m.reduce((a, v, i) => a + v * i, 0);
      const net = flux(p, q).reduce((a, v) => a + v, 0);
      expect(net).toBeCloseTo(centroid(q) - centroid(p), 12);
      expect(Math.abs(net)).toBeLessThanOrEqual(wasserstein1(p, q) + 1e-12);
      expect(dtw(x, y, 3)).toBeLessThanOrEqual(manhattan(x, y));
      expect(dtw(x, y, 0)).toBe(manhattan(x, y));
    }
});

test("recurrence measures stay in range and degenerate cases are undefined", () => {
  const x = [1, 2, 3, 1, 2, 3, 3, 3];
  for (const e of [0, 1, 5])
    for (const w of [0, 2]) {
      const R = recurrence(x, e, w);
      R.forEach((row, i) => row.forEach((v, j) => expect(v).toBe(R[j][i])));
      const m = measures(R, w, 2, 2);
      for (const v of [m.rr, m.det, m.lam, m.div])
        if (v !== null) {
          expect(v).toBeGreaterThanOrEqual(0);
          expect(v).toBeLessThanOrEqual(1);
        }
    }
  const empty = measures(recurrence([0, 10, 20], 1, 0), 0, 2, 2);
  expect(empty.rr).toBe(0);
  expect([empty.det, empty.lam, empty.tt, empty.entr, empty.div]).toEqual([
    null,
    null,
    null,
    null,
    null,
  ]);
  expect(measures(recurrence(x, 1, 100), 100, 2, 2).rr).toBeNull();
});

test("persistence diagrams", () => {
  expect(sublevel([1, 2, 3])).toEqual([]);
  expect(sublevel([3, 3, 3])).toEqual([]);
  const a = sublevel([1, 4, 2, 5, 3, 6]);
  expect(a).toHaveLength(2);
  expect(bottleneck(a, a)).toBe(0);
  expect(bottleneck(a, [])).toBe(1);
  // Stability: a series perturbed by at most δ moves the diagram by at most δ.
  const x = [1, 4, 2, 5, 3, 6];
  const y = x.map((v, i) => v + (i % 2 ? -0.3 : 0.3));
  expect(bottleneck(sublevel(x), sublevel(y))).toBeLessThanOrEqual(0.3 + 1e-12);
});
