import { expect, test } from "@playwright/test";
import { demos, gini, hhi } from "../lib/features/demos/footprint-c";
import type { Demo, Level, Profile } from "../lib/features/types";

const defaults = (d: Demo) =>
  Object.fromEntries(d.params.map((p) => [p.key, p.default]));
const run = (slug: string, input: number[] | Profile) => {
  const d = demos.find((x) => x.id === `footprint/${slug}`)!;
  if (d.kind === "stream") throw new Error("unused");
  return d.kind === "spatial"
    ? d.compute(input as Profile, defaults(d))
    : d.compute(input as number[], defaults(d));
};
const close = (value: number | null, expected: number | null) =>
  expected === null
    ? expect(value).toBeNull()
    : expect(value!).toBeCloseTo(expected, 5);

test("every example reproduces", () => {
  for (const d of demos) {
    if (d.kind === "stream") continue;
    const out =
      d.kind === "spatial"
        ? d.compute(d.example.profile, d.example.params)
        : d.compute(d.example.input, d.example.params);
    expect(out.value, d.id).not.toBeNull();
    expect(out.value!, d.id).toBeCloseTo(d.example.value!, 5);
  }
});

test("demonstration ids are unique", () => {
  expect(new Set(demos.map((d) => d.id)).size).toBe(demos.length);
});

// Deterministic pseudo-random footprints.
let seed = 7;
const next = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
const profiles: Profile[] = Array.from({ length: 200 }, () => ({
  close: 105,
  levels: Array.from({ length: 12 }, (_, i): Level => {
    const empty = next(4) === 0;
    return {
      price: 100 + i,
      buy: empty ? 0 : next(20),
      sell: empty ? 0 : next(20),
    };
  }),
}));
const empty: Profile = {
  close: 100,
  levels: [{ price: 100, buy: 0, sell: 0 }],
};

test("distributional bounds", () => {
  for (const p of profiles) {
    const n = p.levels.length;
    for (const slug of ["volume", "absolute-delta"]) {
      const h = run(`entropy-of-${slug}-across-levels`, p).value!;
      expect(h).toBeGreaterThanOrEqual(0);
      expect(h).toBeLessThanOrEqual(Math.log(n) + 1e-12);
    }
    const volume = p.levels.map((l) => l.buy + l.sell);
    expect(gini(volume)!).toBeGreaterThanOrEqual(-1e-12);
    expect(gini(volume)!).toBeLessThanOrEqual((n - 1) / n + 1e-12);
    expect(hhi(volume)!).toBeGreaterThanOrEqual(1 / n - 1e-12);
    expect(hhi(volume)!).toBeLessThanOrEqual(1);
    expect(
      run("entropy-of-delta-signs-across-levels", p).value!,
    ).toBeLessThanOrEqual(2 / Math.E);
  }
});

test("zero denominators are undefined", () => {
  for (const slug of [
    "entropy-of-volume-across-levels",
    "gini-coefficient-of-absolute-delta",
    "herfindahl-index-of-volume-shares",
    "quantile-span-of-volume-profile-10-90",
    "node-count-above-percentile-threshold",
    "local-wall-dominance-ratio",
    "local-resistance-support-mass-ratio",
    "local-absorption-abs-delta-ratio",
    "local-absorption-concentration",
    "local-nearest-ewma-liquidity-wall-distance-above-close",
    "local-distance-to-nearest-high-absorption-level",
  ])
    expect(run(slug, empty).value, slug).toBeNull();
  for (const slug of [
    "cosine-similarity-of-volume-profiles",
    "profile-churn-score",
    "change-in-wall-location",
  ])
    expect(run(slug, [1, 1, 0, 0]).value, slug).toBeNull();
});

test("local-window identities", () => {
  for (const p of profiles) {
    const v = (slug: string) => run(slug, p).value!;
    const volume = v("local-total-ewma-volume");
    const abs = v("local-total-ewma-absolute-delta");
    expect(v("local-ewma-bid-volume") + v("local-ewma-ask-volume")).toBe(
      volume,
    );
    expect(2 * v("local-ewma-absorption")).toBe(volume - abs);
    expect(Math.abs(v("local-total-ewma-delta"))).toBeLessThanOrEqual(abs);
    const ratio = run("local-absorption-abs-delta-ratio", p).value;
    if (ratio !== null) close(ratio, (volume / abs - 1) / 2);
    const dominance = run("local-wall-dominance-ratio", p).value;
    if (dominance !== null) {
      expect(dominance).toBeGreaterThanOrEqual(1);
      expect(dominance).toBeLessThanOrEqual(7);
    }
  }
});

test("profile comparison identities", () => {
  for (let i = 1; i < profiles.length; i++) {
    const volume = (p: Profile) => p.levels.map((l) => l.buy + l.sell);
    const input = [...volume(profiles[i - 1]), ...volume(profiles[i])];
    const l1 = run("l1-distance-between-volume-profiles", input).value!;
    const l2 = run("l2-distance-between-volume-profiles", input).value!;
    expect(l2).toBeLessThanOrEqual(l1 + 1e-9);
    const cos = run("cosine-similarity-of-volume-profiles", input).value!;
    expect(cos).toBeGreaterThanOrEqual(0);
    expect(cos).toBeLessThanOrEqual(1 + 1e-12);
  }
});

test("the EWMA state is prefix invariant", () => {
  const d = demos.find((x) => x.id === "footprint/local-window-state")!;
  if (d.kind !== "sequence") throw new Error("sequence expected");
  const input = [8, 0, 0, 4, 9, 1];
  const whole = d.compute(input, { half: 2 }).series!;
  for (let n = 1; n <= input.length; n++)
    expect(d.compute(input.slice(0, n), { half: 2 }).series).toEqual(
      whole.slice(0, n),
    );
});

test("state page: zero start is canonical, first-bar seed is the variant", () => {
  const d = demos.find((x) => x.id === "footprint/local-window-state")!;
  if (d.kind !== "sequence") throw new Error("sequence expected");
  expect(d.compute([8, 0, 0, 4], { half: 1, seed: 0 }).series).toEqual([
    4, 2, 1, 2.5,
  ]);
  expect(d.compute([8, 0, 0, 4], { half: 1, seed: 1 }).series).toEqual([
    8, 4, 2, 3,
  ]);
});

test("per-bar demonstrations use the contiguous ladder", () => {
  const row = (price: number, buy: number) => ({ price, buy, sell: 0 });
  const gappy: Profile = { close: 100, levels: [row(102, 3), row(100, 1)] };
  const dense: Profile = {
    close: 100,
    levels: [row(100, 1), row(101, 0), row(102, 2), row(102, 1)],
  };
  for (const slug of [
    "gini-coefficient-of-per-level-volume",
    "node-count-above-percentile-threshold",
    "entropy-of-delta-signs-across-levels",
  ])
    close(run(slug, gappy).value, run(slug, dense).value);
  close(run("gini-coefficient-of-per-level-volume", gappy).value, 0.5);
});

test("tied walls go to the level nearest the close", () => {
  const d = demos.find((x) => x.id === "footprint/change-in-wall-location")!;
  if (d.kind !== "sequence") throw new Error("sequence expected");
  const input = [6, 8, 8, 0, 4, 6, 12, 6];
  expect(d.compute(input, { cprev: 1, ccur: 2 }).value).toBe(1);
  expect(d.compute(input, { cprev: 2, ccur: 2 }).value).toBe(0);
});
