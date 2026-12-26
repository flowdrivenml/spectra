import { readFileSync, existsSync } from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";
import { demos, profile } from "../lib/features/demos/footprint-a";
import { ladder, pointOfControl } from "../lib/features/footprint";
import type { Profile, SpatialDemo } from "../lib/features/types";

const all = demos as SpatialDemo[];
const run = (slug: string, input: Profile = profile, params = {}) => {
  const d = all.find((x) => x.id === `footprint/${slug}`)!;
  return d.compute(input, { ...d.example.params, ...params });
};
const value = (slug: string, input: Profile = profile, params = {}) =>
  run(slug, input, params).value;

const swap: Profile = {
  ...profile,
  levels: profile.levels.map((l) => ({ ...l, buy: l.sell, sell: l.buy })),
};
const shifted: Profile = {
  close: profile.close + 1000,
  levels: profile.levels.map((l) => ({ ...l, price: l.price + 1000 })),
};
const scaled: Profile = {
  ...profile,
  levels: profile.levels.map((l) => ({
    ...l,
    buy: l.buy * 7,
    sell: l.sell * 7,
  })),
};

test("every demonstration reproduces its example and has a page", () => {
  expect(all).toHaveLength(37);
  for (const d of all) {
    const got = d.compute(d.example.profile, d.example.params).value;
    expect(got, d.id).not.toBeNull();
    expect(got!, d.id).toBeCloseTo(d.example.value!, 5);
    const page = path.join("content/features", `${d.id}.mdx`);
    expect(existsSync(page), page).toBe(true);
    expect(readFileSync(page, "utf8")).toContain(
      `<FeatureDemo id="${d.id}" />`,
    );
  }
});

test("empty and one-level footprints never produce NaN or infinity", () => {
  const cases: Profile[] = [
    { close: 1, levels: [] },
    { close: 1, levels: [{ price: 1, buy: 0, sell: 0 }] },
    { close: 1, levels: [{ price: 1, buy: 3, sell: 3 }] },
    { close: 9, levels: [{ price: 1, buy: 3, sell: 0 }] },
  ];
  for (const input of cases)
    for (const d of all) {
      const out = d.compute(input, d.example.params);
      for (const v of [out.value, ...(out.perLevel ?? [])])
        expect(v === null || Number.isFinite(v), d.id).toBe(true);
      if (ladder(input.levels).length === 0) expect(out.value).toBeNull();
    }
});

test("zero denominators are undefined, not zero", () => {
  const balanced: Profile = {
    close: 1,
    levels: [
      { price: 1, buy: 3, sell: 3 },
      { price: 2, buy: 5, sell: 5 },
    ],
  };
  for (const slug of [
    "delta-concentration",
    "top-3-delta-concentration",
    "delta-center-of-mass-signed",
    "absolute-delta-center-of-mass",
    "distance-between-volume-com-and-delta-com",
    "delta-skew-across-levels",
    "delta-kurtosis-across-levels",
  ])
    expect(value(slug, balanced), slug).toBeNull();
});

test("side swap, translation and scaling symmetries", () => {
  for (const s of [
    "total-delta",
    "net-imbalance-ratio",
    "mean-level-imbalance",
    "median-level-imbalance",
    "delta-skew-across-levels",
  ])
    expect(value(s, swap)!, s).toBeCloseTo(-value(s)!, 10);
  expect(value("max-level-imbalance-ratio", swap)).toBeCloseTo(
    -value("min-level-imbalance-ratio")!,
    10,
  );
  expect(value("delta-center-of-mass-signed", swap)).toBeCloseTo(103.5, 10);
  for (const s of [
    "delta-center-of-mass-signed",
    "absolute-delta-center-of-mass",
    "volume-center-of-mass",
    "liquidity-wall-level",
  ])
    expect(value(s, shifted)! - 1000, s).toBeCloseTo(value(s)!, 10);
  for (const s of [
    "net-imbalance-ratio",
    "delta-concentration",
    "volume-concentration",
    "volume-kurtosis-across-levels",
    "thin-air-fraction",
    "volume-near-extremes-vs-mid",
  ])
    expect(value(s, scaled)!, s).toBeCloseTo(value(s)!, 10);
});

test("identities and bounds on pseudo-random ladders", () => {
  let seed = 1;
  const next = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
  for (let t = 0; t < 200; t++) {
    const L = 1 + next(12);
    const levels = Array.from({ length: L }, (_, i) => ({
      price: 50 + i,
      buy: next(4) ? next(30) : 0,
      sell: next(4) ? next(30) : 0,
    }));
    const input = { close: 50 + next(L), levels };
    const rows = ladder(levels);
    if (!rows.length) continue;
    const v = (s: string) => value(s, input);
    const V = v("total-volume")!;
    const A = v("total-absolute-delta")!;
    const matched = rows.reduce((a, r) => a + Math.min(r.buy, r.sell), 0);
    expect(A).toBe(V - 2 * matched);
    expect(Math.abs(v("total-delta")!)).toBeLessThanOrEqual(A);
    expect(v("delta-dispersion-standard-deviation")!).toBeLessThanOrEqual(
      A / Math.sqrt(rows.length) + 1e-9,
    );
    const c = v("volume-concentration")!;
    expect(v("top-3-volume-concentration")!).toBeGreaterThanOrEqual(c - 1e-12);
    expect(
      v("fraction-of-ask-dominant-levels")! +
        v("fraction-of-bid-dominant-levels")!,
    ).toBeLessThanOrEqual(1 + 1e-12);
    const g = v("delta-skew-across-levels");
    const k = v("delta-kurtosis-across-levels");
    const n = rows.length;
    if (g !== null && k !== null) {
      expect(Math.abs(g)).toBeLessThanOrEqual(
        (n - 2) / Math.sqrt(n - 1) + 1e-9,
      );
      expect(k).toBeGreaterThanOrEqual(1 + g * g - 1e-9);
      expect(k).toBeLessThanOrEqual((n * n - 3 * n + 3) / (n - 1) + 1e-9);
    }
  }
});

test("signed delta center can leave the price range", () => {
  const input = {
    close: 2,
    levels: [
      { price: 1, buy: 10, sell: 0 },
      { price: 2, buy: 0, sell: 9 },
    ],
  };
  expect(value("delta-center-of-mass-signed", input)).toBe(-8);
});

test("point-of-control ties go to the level nearest the close, then lower", () => {
  const rows = ladder([
    { price: 1, buy: 5, sell: 0 },
    { price: 3, buy: 5, sell: 0 },
  ]);
  expect(pointOfControl(rows, 3)).toBe(2);
  expect(pointOfControl(rows, 2)).toBe(0);
});

test("per-level output follows the order of the given levels", () => {
  const reversed = { ...profile, levels: [...profile.levels].reverse() };
  expect(run("total-delta", reversed).perLevel).toEqual([2, 0, 8, 4, -6]);
});
