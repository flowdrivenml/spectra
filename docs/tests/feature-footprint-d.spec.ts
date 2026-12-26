import { expect, test } from "@playwright/test";
import { demos } from "../lib/features/demos/footprint-d";
import type { Profile, SpatialDemo, StreamDemo } from "../lib/features/types";

const spatial = demos.filter((d): d is SpatialDemo => d.kind === "spatial");
const streams = demos.filter((d): d is StreamDemo => d.kind === "stream");
const get = (slug: string) =>
  spatial.find((d) => d.id === `footprint/${slug}`)!;
const value = (
  slug: string,
  profile: Profile,
  extra: Record<string, number> = {},
) => {
  const d = get(slug);
  return d.compute(profile, { ...d.example.params, ...extra }).value;
};
const run = (d: StreamDemo, events = d.example.events) => {
  let state = d.init(d.example.params);
  return events.map((e) => {
    const r = d.step(state, e, d.example.params);
    state = r.state;
    return r.value;
  });
};
const close = (a: number | null, b: number | null) =>
  b === null ? expect(a).toBeNull() : expect(a!).toBeCloseTo(b, 10);

// Deterministic pseudo-random profiles.
let seed = 7;
const rand = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
const profiles: Profile[] = Array.from({ length: 200 }, () => ({
  close: 100,
  levels: Array.from({ length: 11 }, (_, i) => ({
    price: 95 + i,
    buy: rand(3) ? rand(50) : 0,
    sell: rand(3) ? rand(50) : 0,
  })),
}));

test("every example reproduces", () => {
  for (const d of spatial)
    close(
      d.compute(d.example.profile, d.example.params).value,
      d.example.value,
    );
  for (const d of streams)
    run(d).forEach((v, i) => close(v, d.example.values[i]));
});

test("ids are unique", () => {
  expect(new Set(demos.map((d) => d.id)).size).toBe(demos.length);
});

test("stream demos are prefix invariant and reset on a gap", () => {
  for (const d of streams) {
    const all = run(d);
    for (let n = 1; n <= d.example.events.length; n++)
      expect(run(d, d.example.events.slice(0, n))).toEqual(all.slice(0, n));
    const gapped = run(d, [
      ...d.example.events,
      { kind: "gap", t: 99 },
      ...d.example.events,
    ]);
    expect(gapped.slice(-all.length)).toEqual(all);
  }
});

test("empty window: undefined rather than invented", () => {
  const empty: Profile = { close: 100, levels: [] };
  for (const slug of [
    "local-volume-com",
    "local-delta-com",
    "local-volume-concentration",
    "local-abs-delta-concentration",
    "local-close-vs-wall",
    "local-first-liquidity-above",
  ])
    expect(value(slug, empty)).toBeNull();
  expect(value("local-empty-level-count", empty)).toBe(5);
  expect(value("local-largest-gap", empty)).toBe(5);
});

test("bounds and identities", () => {
  const k = 3;
  const sxx = (k * (k + 1) * (2 * k + 1)) / 3;
  for (const p of profiles) {
    const mass = p.levels
      .filter((l) => Math.abs(l.price - 100) <= k)
      .reduce((s, l) => s + l.buy + l.sell, 0);
    if (!mass) continue;
    const com = value("local-volume-com", p, { k })!;
    expect(Math.abs(com)).toBeLessThanOrEqual(k);
    expect(value("local-volume-slope", p, { k })!).toBeCloseTo(
      (com * mass) / sxx,
      8,
    );
    close(value("local-close-vs-volume-com", p, { k }), -com);
    const conc = value("local-volume-concentration", p, { k })!;
    expect(conc).toBeGreaterThanOrEqual(1 / (2 * k + 1) - 1e-12);
    expect(conc).toBeLessThanOrEqual(1);
    close(
      value("local-volume-polyfit", p, { k, coef: 2 }),
      value("local-volume-curvature", p, { k }),
    );
    expect(value("local-largest-gap", p, { k })!).toBeLessThanOrEqual(
      value("local-empty-level-count", p, { k })!,
    );
  }
});

test("a mirror-symmetric profile has non-zero slope difference", () => {
  const p: Profile = {
    close: 100,
    levels: [-2, -1, 1, 2].map((o) => ({
      price: 100 + o,
      buy: Math.abs(o),
      sell: 0,
    })),
  };
  const out = get("local-slope-asymmetry").compute(p, { k: 2 });
  expect(out.value).toBe(2);
  expect(out.vars.outwardDifference).toBe(0);
  close(value("local-volume-dct", p, { order: 1 }), 0);
});
