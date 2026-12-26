import { expect, test } from "@playwright/test";
import { demos } from "../lib/features/demos/footprint-b";
import type { Profile, SpatialDemo, StreamDemo } from "../lib/features/types";
import type { MarketEvent } from "../lib/sampling/types";

const spatial = demos.filter((d): d is SpatialDemo => d.kind === "spatial");
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const streams = demos.filter((d): d is StreamDemo<any> => d.kind === "stream");
const spatialById = (slug: string) =>
  spatial.find((d) => d.id === `footprint/${slug}`)!;
const defaults = (d: SpatialDemo) => d.example.params;

function run(d: (typeof streams)[number], events: MarketEvent[]) {
  let state = d.init(d.example.params);
  return events.map((event) => {
    const before = JSON.stringify(state);
    const next = d.step(state, event, d.example.params);
    expect(JSON.stringify(state), `${d.id} mutates state`).toBe(before);
    state = next.state;
    return next.value;
  });
}
function close(actual: number | null, expected: number | null, label: string) {
  if (expected === null) expect(actual, label).toBeNull();
  else expect(actual, label).toBeCloseTo(expected, 10);
}

/** Deterministic pseudo-random footprints. */
function profiles(count: number): Profile[] {
  let seed = 7;
  const next = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
  return Array.from({ length: count }, () => {
    const size = 1 + next(9);
    const levels = Array.from({ length: size }, (_, i) => ({
      price: 500 + i,
      buy: next(4) * next(10),
      sell: next(4) * next(10),
    }));
    return { levels, close: 500 + next(size) };
  });
}

test("ids are unique", () => {
  expect(new Set(demos.map((d) => d.id)).size).toBe(demos.length);
});

test("every spatial example reproduces", () => {
  for (const d of spatial)
    close(
      d.compute(d.example.profile, d.example.params).value,
      d.example.value,
      d.id,
    );
});

test("every stream example reproduces", () => {
  for (const d of streams) {
    const values = run(d, d.example.events);
    expect(values.length, d.id).toBe(d.example.values.length);
    values.forEach((v, i) => close(v, d.example.values[i], `${d.id} #${i}`));
  }
});

test("stream values do not depend on later events", () => {
  for (const d of streams) {
    const all = run(d, d.example.events);
    expect(run(d, d.example.events.slice(0, 2))).toEqual(all.slice(0, 2));
  }
});

test("a gap discards the bar and the price-tick reference", () => {
  const gap: MarketEvent = { kind: "gap", t: 1 };
  for (const d of streams) {
    const [first, ...rest] = d.example.events;
    const values = run(d, [...d.example.events, gap, first, ...rest]);
    expect(values[d.example.events.length], d.id).toBeNull();
    expect(values.slice(d.example.events.length + 1), d.id).toEqual(
      run(d, d.example.events),
    );
  }
});

test("bounds and identities on random footprints", () => {
  const value = (slug: string, p: Profile) =>
    spatialById(slug).compute(p, defaults(spatialById(slug))).value;
  for (const p of profiles(300)) {
    const volume = p.levels.reduce((t, l) => t + l.buy + l.sell, 0);
    const absDelta = p.levels.reduce((t, l) => t + Math.abs(l.buy - l.sell), 0);
    const total = value("total-absorption", p)!;
    if (volume === 0) {
      expect(total).toBeNull();
      continue;
    }
    expect(total).toBeCloseTo((volume - absDelta) / 2, 10);
    const ratio = value("absorption-ratio", p);
    expect(ratio!).toBeGreaterThanOrEqual(0);
    expect(ratio!).toBeLessThanOrEqual(0.5);
    if (total === 0) {
      expect(value("absorption-concentration", p)).toBeNull();
      expect(value("absorption-center-of-mass", p)).toBeNull();
    }
    // The ladder runs from the lowest to the highest level with volume.
    const traded = p.levels.filter((l) => l.buy + l.sell > 0);
    const height = traded[traded.length - 1].price - traded[0].price + 1;
    const flips = value("delta-sign-flip-count", p)!;
    expect(value("mean-run-length", p)!).toBeCloseTo(height / (flips + 1), 10);
    if (height < 2) {
      expect(value("slope-of-delta-vs-level", p)).toBeNull();
      expect(value("local-smoothness-of-delta-profile", p)).toBeNull();
    }
    if (height < 3) expect(value("curvature-of-delta-profile", p)).toBeNull();
  }
});

test("merging two footprints cannot lower total overlap", () => {
  const d = spatialById("total-absorption");
  const list = profiles(100);
  for (let i = 1; i < list.length; i++) {
    const merged = {
      levels: [...list[i - 1].levels, ...list[i].levels],
      close: 500,
    };
    expect(d.compute(merged, {}).value ?? 0).toBeGreaterThanOrEqual(
      (d.compute(list[i - 1], {}).value ?? 0) +
        (d.compute(list[i], {}).value ?? 0),
    );
  }
});

test("rejection and acceptance partition the pressure flag", () => {
  const rejection = spatialById("rejection-signature");
  const acceptance = spatialById("acceptance-signature");
  const high = spatialById("extreme-pressure-at-high");
  for (const p of profiles(200)) {
    const params: Record<string, number> = { ...defaults(rejection), side: 1 };
    const pressure = high.compute(p, params).value;
    const a = rejection.compute(p, params).value;
    const b = acceptance.compute(p, params).value;
    if (pressure === null) expect([a, b]).toEqual([null, null]);
    else expect(a! + b!).toBe(Number(Math.abs(pressure) > params.tau));
  }
});

test("untraded ticks become zero rows", () => {
  const sparse = {
    levels: [
      { price: 10, buy: 3, sell: 0 },
      { price: 13, buy: 3, sell: 0 },
    ],
    close: 13,
  };
  expect(spatialById("delta-sign-flip-count").compute(sparse, {}).value).toBe(
    2,
  );
  expect(spatialById("max-volume-gradient").compute(sparse, {}).value).toBe(3);
});

test("volume-less levels do not extend the ladder", () => {
  for (const d of spatial) {
    const { profile, params } = d.example;
    const padded = {
      ...profile,
      levels: [
        { price: 90, buy: 0, sell: 0 },
        ...profile.levels,
        { price: 120, buy: 0, sell: 0 },
      ],
    };
    expect(d.compute(padded, params).value, d.id).toBe(
      d.compute(profile, params).value,
    );
  }
});
