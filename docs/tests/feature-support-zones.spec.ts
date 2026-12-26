// Zone detectors, transitions, experimental features and the laboratory replay.
import { expect, test } from "@playwright/test";
import { demos, path, profile } from "../lib/features/demos/support-zones";
import {
  END,
  defaults,
  replay,
  scenarioEvents,
  flowsOver,
  type LabEvent,
  scenarioIds,
  weight,
  type Config,
} from "../lib/features/sr-lab";
import { runZone, type ZoneConfig } from "../lib/features/sr-transitions";
import {
  peaks,
  prominence,
  trackZones,
  watershed,
  zonesOf,
  threshold,
  modes,
  kde,
  meanShift,
} from "../lib/features/sr-zones";

test("every example reproduces", () => {
  expect(new Set(demos.map((d) => d.id)).size).toBe(demos.length);
  for (const d of demos) {
    let value: number | null = null;
    if (d.kind === "sequence")
      value = d.compute(d.example.input, d.example.params).value;
    else if (d.kind === "spatial")
      value = d.compute(d.example.profile, d.example.params).value;
    const expected = "value" in d.example ? d.example.value : null;
    expect(value, d.id).toBeCloseTo(expected!, 9);
  }
});

test("empty and zero inputs give no value or zero, never a non-finite one", () => {
  for (const d of demos) {
    const results =
      d.kind === "sequence"
        ? [[], [0, 0, 0, 0, 0, 0]].map((x) => d.compute(x, d.example.params))
        : d.kind === "spatial"
          ? [d.compute({ levels: [], close: 100 }, d.example.params)]
          : [];
    for (const r of results)
      expect(r.value === null || Number.isFinite(r.value), d.id).toBe(true);
  }
});

test("detectors: prominence, watershed and mean shift agree as stated", () => {
  for (let d = 0.5; d <= 9; d += 0.5) {
    const kept = peaks(profile).filter((i) => prominence(profile, i) >= d);
    // The last tick is not an interior peak and belongs to the basin at 10.
    const basins = zonesOf(profile, watershed(profile, d));
    expect(basins.length).toBe(Math.max(1, kept.length));
  }
  const shift = meanShift(profile, 1).modes;
  modes(kde(profile, 1)).forEach((grid, i) =>
    expect(Math.abs(grid - shift[i])).toBeLessThanOrEqual(0.5),
  );
});

test("zone identity follows overlap and never edits earlier output", () => {
  const zones = (v: number[]) => zonesOf(v, threshold(v, 0.5));
  const a = trackZones([], zones([0, 5, 5, 0, 0, 5]), 1, 1);
  const snapshot = JSON.stringify(a.zones);
  const b = trackZones(a.zones, zones([0, 0, 5, 5, 5, 5]), 2, a.nextId);
  expect(JSON.stringify(a.zones)).toBe(snapshot);
  expect(b.zones.map((z) => [z.id, z.born])).toEqual([[1, 1]]);
  const c = trackZones(b.zones, zones([0, 0, 5, 0, 0, 5]), 3, b.nextId);
  expect(c.zones.map((z) => z.id)).toEqual([1, 3]);
});

const config: ZoneConfig = {
  lower: 99,
  upper: 101,
  side: 1,
  approach: 3,
  hysteresis: 1,
  touch: 0,
  reject: 3,
  margin: 1,
  dwell: 2,
  timeout: 100,
};

test("state machine: prefix invariance and confirmation order", () => {
  const full = runZone(path, config);
  for (let n = 1; n <= path.length; n++)
    expect(runZone(path.slice(0, n), config)).toEqual(full.slice(0, n));
  const log = full.flatMap((s) => s.events);
  expect(log.indexOf("breakout candidate")).toBeLessThan(
    log.indexOf("breakout confirmed"),
  );
  expect(log.indexOf("breakout confirmed")).toBeLessThan(log.indexOf("retest"));
  expect(
    runZone([105, 100, 97, 100, 104], config).flatMap((s) => s.events),
  ).toContain("false breakout");
  // A resistance zone is the mirror image of a support zone.
  const mirrored = runZone(
    path.map((p) => 200 - p),
    { ...config, side: -1 },
  );
  expect(mirrored.map((s) => s.events)).toEqual(full.map((s) => s.events));
});

const variants: Partial<Config>[] = [
  {},
  {
    window: 60,
    width: 2,
    support: "absorbed",
    resistance: "historical",
    reference: "vwap",
    weighting: "gaussian",
    normalization: "mean",
    halfLife: null,
  },
];

test("replay never uses later events", () => {
  for (const id of ["G", "H"] as const) {
    const events = scenarioEvents(id);
    for (const variant of variants) {
      const c = { ...defaults, ...variant };
      const t = 137;
      const prefix = events.filter((e) => e.t <= t * 1000);
      expect(replay(events, t, c)).toEqual(replay(prefix, t, c));
      const later = replay(events, END, c).outputs.filter((o) => o.t < t);
      expect(later).toEqual(
        replay(events, t, c).outputs.slice(0, later.length),
      );
    }
  }
});

test("incremental and rebuilt memory give the same rows", () => {
  const events = scenarioEvents("B");
  const a = replay(events, 200, defaults);
  const b = replay(events, 200, { ...defaults, window: 1000 });
  a.rows.forEach((row, i) => {
    expect(b.rows[i].sell).toBeCloseTo(row.sell, 8);
    expect(b.rows[i].absorbedSell).toBeCloseTo(row.absorbedSell, 8);
  });
});

test("every scenario produces finite outputs and a valid book", () => {
  for (const id of scenarioIds) {
    const events = scenarioEvents(id);
    for (const e of events)
      if (e.kind === "book") expect(e.bids[0][0]).toBeLessThan(e.asks[0][0]);
    const f = replay(events, END, defaults);
    for (const o of f.outputs)
      for (const v of [o.support, o.resistance])
        expect(v === null || (Number.isFinite(v) && v >= 0)).toBe(true);
    expect(f.zones.length).toBeGreaterThan(0);
  }
});

test("E1 and E2 end with identical books and different histories", () => {
  const [a, b] = (["E1", "E2"] as const).map((id) => scenarioEvents(id));
  expect(a.at(-1)).toEqual(b.at(-1));
  const [x, y] = [a, b].map((e) => replay(e, END, defaults));
  const depth = (f: typeof x) => f.rows.map((r) => [r.price, r.bid, r.ask]);
  const near = (f: typeof x) => depth(f).filter((r) => r[1] || r[2]);
  expect(near(x)).toEqual(near(y));
  expect(x.outputs.at(-1)!.support).toBeGreaterThan(y.outputs.at(-1)!.support!);
});

test("weights are one at zero distance and do not increase with distance", () => {
  for (const kind of [
    "uniform",
    "exponential",
    "gaussian",
    "inverse",
    "window",
  ] as const) {
    expect(weight(kind, 0, 5)).toBe(1);
    for (let d = 1; d < 20; d++)
      expect(weight(kind, d, 5)).toBeLessThanOrEqual(weight(kind, d - 1, 5));
  }
});

test("executions consume displayed size and the book is conserved", () => {
  // Collected and asserted once: one expect per level is slow.
  const broken: string[] = [];
  for (const id of scenarioIds) {
    const events = scenarioEvents(id);
    let previous: Extract<LabEvent, { kind: "book" }> | null = null;
    let since: LabEvent[] = [];
    let time = 0;
    for (const e of events) {
      if (e.t < time) broken.push(`${id} order ${e.t}`);
      time = e.t;
      if (e.kind !== "book") {
        since.push(e);
        continue;
      }
      for (const [price, size] of [...e.bids, ...e.asks])
        if (!(size > 0)) broken.push(`${id} empty ${price} at ${e.t}`);
      if (previous) {
        const flows = flowsOver(since, previous.t / 1000, e.t / 1000);
        for (const side of ["bid", "ask"] as const) {
          const [old, next] = [previous, e].map(
            (b) => new Map(side === "bid" ? b.bids : b.asks),
          );
          for (const [price, size] of next) {
            const f = flows[side].get(price);
            // A level new to the published range has no known predecessor.
            const edge = [...old.keys()].at(-1)!;
            if (side === "bid" ? price < edge : price > edge) continue;
            const out = (f?.executed ?? 0) + (f?.withdrawn ?? 0);
            const delta = (old.get(price) ?? 0) + (f?.replenished ?? 0) - out;
            if (delta !== size) broken.push(`${id} ${side} ${price} at ${e.t}`);
          }
        }
      }
      previous = e;
      since = [];
    }
  }
  expect(broken.slice(0, 5)).toEqual([]);
});

const bidSize = (events: LabEvent[], second: number, price: number) => {
  const book = events.find((e) => e.kind === "book" && e.t === second * 1000);
  return book?.kind === "book" ? new Map(book.bids).get(price) : undefined;
};

test("scenario B holds by replenishment and scenario C by withdrawal", () => {
  const b = scenarioEvents("B");
  const held = flowsOver(b, 100, 190).bid.get(97)!;
  expect(held.executed).toBeGreaterThan(900);
  // Far more traded than was ever displayed, yet the level stays.
  expect(held.replenished).toBeGreaterThan(0.9 * held.executed);
  for (let t = 100; t <= 190; t++) {
    expect(bidSize(b, t, 97)).toBeGreaterThan(45);
    // The publication shows that second's executions taken out.
    expect(bidSize(b, t, 97)).toBeLessThan(63);
  }
  const c = scenarioEvents("C");
  const pulled = flowsOver(c, 139, 140).bid.get(96)!;
  expect(pulled.withdrawn).toBeGreaterThanOrEqual(75);
  expect(pulled.executed).toBe(0);
  expect(bidSize(c, 139, 96)! - bidSize(c, 140, 96)!).toBeGreaterThan(75);
});

test("the ledger never reads later events", () => {
  const events = scenarioEvents("B");
  const prefix = events.filter((e) => e.t <= 150000);
  expect(replay(events, 150, defaults).flows).toEqual(
    replay(prefix, 150, defaults).flows,
  );
});
