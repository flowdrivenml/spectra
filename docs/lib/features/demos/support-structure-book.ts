import {
  emptyTrack,
  displayedAt,
  best,
  track,
  type Track,
} from "./spatial-state";
import type { Demo, Profile, SpatialDemo, StreamDemo } from "../types";
import type { MarketEvent } from "../../sampling/types";
import { ID, param, side, type Result } from "./support-structure-common";

/** Resting size at a level on one side of the reference: -1 bids, 1 asks. */
const resting = (l: Profile["levels"][number], ref: number, c: number) =>
  c < 0 ? (l.price < ref ? (l.bid ?? 0) : 0) : l.price > ref ? (l.ask ?? 0) : 0;

const lv = (price: number, bid: number, ask: number) => ({
  price,
  buy: 0,
  sell: 0,
  bid,
  ask,
});
const book: Profile = {
  close: 100,
  levels: [
    lv(96, 12, 0),
    lv(97, 4, 0),
    lv(98, 20, 0),
    lv(99, 6, 0),
    lv(101, 0, 5),
    lv(102, 0, 15),
    lv(103, 0, 3),
    lv(104, 0, 30),
  ],
};
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

const mass: SpatialDemo = {
  kind: "spatial",
  id: ID + "book-liquidity-mass",
  title: "Displayed liquidity mass on one side",
  params: [
    param(
      "k",
      "K",
      "Window",
      3,
      [1, 20, 1],
      "ticks",
      "Ticks from the reference included.",
      "Includes more distant size.",
    ),
    side(-1),
  ],
  compute(profile, { k, side: c }): Result {
    const perLevel = profile.levels.map((l) =>
      Math.abs(l.price - profile.close) <= k ? resting(l, profile.close, c) : 0,
    );
    const value = profile.levels.length ? sum(perLevel) : null;
    return { value, perLevel, vars: { mass: value, ticks: k } };
  },
  example: { profile: book, params: { k: 3, side: -1 }, value: 30 },
};

const weighted: SpatialDemo = {
  kind: "spatial",
  id: ID + "distance-weighted-liquidity",
  title: "Distance-weighted displayed liquidity",
  params: [
    param(
      "half",
      "d_{1/2}",
      "Half distance",
      2,
      [0.5, 20, 0.5],
      "ticks",
      "Distance at which the weight is one half.",
      "Distant size counts for more.",
    ),
    param(
      "output",
      "o",
      "Output: 0 below, 1 above, 2 asymmetry",
      0,
      [0, 2, 1],
      "none",
      "Which quantity is reported.",
      "Selects the next output.",
    ),
  ],
  compute(profile, { half, output }): Result {
    const w = (p: number) => 2 ** (-Math.abs(p - profile.close) / half);
    const part = (c: number) =>
      profile.levels.map((l) => resting(l, profile.close, c) * w(l.price));
    const b = sum(part(-1));
    const a = sum(part(1));
    const asymmetry = a + b > 0 ? (b - a) / (a + b) : null;
    const value =
      output === 2 ? asymmetry : profile.levels.length ? [b, a][output] : null;
    return {
      value,
      perLevel: output === 1 ? part(1) : part(-1),
      vars: { below: b, above: a, asymmetry },
    };
  },
  example: {
    profile: book,
    params: { half: 2, output: 0 },
    value: 18.65685424949238,
  },
};

const largest: SpatialDemo = {
  kind: "spatial",
  id: ID + "largest-visible-wall",
  title: "Largest visible level on one side",
  params: [side(-1)],
  compute(profile, { side: c }): Result {
    const sizes = profile.levels.map((l) => resting(l, profile.close, c));
    const top = Math.max(0, ...sizes);
    if (!top) return { value: null, perLevel: sizes, vars: { price: null } };
    const price = profile.levels
      .filter((_, i) => sizes[i] === top)
      .map((l) => l.price)
      .sort(
        (a, b) => Math.abs(a - profile.close) - Math.abs(b - profile.close),
      )[0];
    return {
      value: top,
      perLevel: sizes,
      vars: { price, distance: Math.abs(price - profile.close), size: top },
    };
  },
  example: { profile: book, params: { side: -1 }, value: 20 },
};

const nearest: SpatialDemo = {
  kind: "spatial",
  id: ID + "nearest-significant-wall",
  title: "Distance to the nearest significant displayed level",
  params: [
    param(
      "m",
      "m",
      "Multiple of the median size",
      1.5,
      [1, 10, 0.5],
      "none",
      "A level qualifies at this multiple of the median occupied size.",
      "Fewer levels qualify.",
    ),
    side(-1),
  ],
  compute(profile, { m, side: c }): Result {
    const occupied = profile.levels.flatMap((l) =>
      [l.bid ?? 0, l.ask ?? 0].filter((q) => q > 0),
    );
    if (!occupied.length) return { value: null, vars: { threshold: null } };
    const threshold = m * median(occupied);
    const perLevel = profile.levels.map((l) => {
      const q = resting(l, profile.close, c);
      return q >= threshold ? q : 0;
    });
    const distances = profile.levels
      .filter((_, i) => perLevel[i] > 0)
      .map((l) => Math.abs(l.price - profile.close));
    const value = distances.length ? Math.min(...distances) : null;
    return { value, perLevel, vars: { threshold, distance: value } };
  },
  example: { profile: book, params: { m: 1.5, side: -1 }, value: 2 },
};

const shelf: SpatialDemo = {
  kind: "spatial",
  id: ID + "liquidity-shelf",
  title: "Width of the shelf around the largest level",
  params: [
    param(
      "f",
      "f",
      "Fraction of the peak",
      0.5,
      [0.05, 1, 0.05],
      "none",
      "A neighbouring tick belongs to the shelf at this fraction of the peak size.",
      "Narrower shelf.",
    ),
    side(-1),
  ],
  compute(profile, { f, side: c }): Result {
    const size = new Map(
      profile.levels.map((l) => [l.price, resting(l, profile.close, c)]),
    );
    const at = (p: number) => size.get(p) ?? 0;
    const peak = Math.max(0, ...size.values());
    if (!peak) return { value: null, vars: { peak: null } };
    const top = [...size.keys()]
      .filter((p) => at(p) === peak)
      .sort(
        (a, b) => Math.abs(a - profile.close) - Math.abs(b - profile.close),
      )[0];
    let lo = top;
    let hi = top;
    while (at(lo - 1) >= f * peak) lo--;
    while (at(hi + 1) >= f * peak) hi++;
    const perLevel = profile.levels.map((l) =>
      l.price >= lo && l.price <= hi ? at(l.price) : 0,
    );
    const value = hi - lo + 1;
    return {
      value,
      perLevel,
      vars: { lower: lo, upper: hi, width: value, mass: sum(perLevel), peak },
    };
  },
  example: {
    profile: {
      close: 100,
      levels: [
        lv(95, 2, 0),
        lv(96, 14, 0),
        lv(97, 18, 0),
        lv(98, 20, 0),
        lv(99, 6, 0),
      ],
    },
    params: { f: 0.5, side: -1 },
    value: 3,
  },
};

const snap = (
  t: number,
  bids: [number, number][],
  asks: [number, number][] = [[101, 10]],
): MarketEvent => ({ kind: "book", t, bids, asks });
const priceParam = (value: number) =>
  param(
    "price",
    "p",
    "Bid price tracked",
    value,
    [1, 2000, 1],
    "ticks",
    "The fixed absolute price observed.",
    "Watches a higher price.",
  );

type Remembered = {
  d: number | null;
  t: number;
  i: number;
  w: number;
  n: number;
};
const remembered: StreamDemo<Remembered> = {
  kind: "stream",
  id: ID + "time-weighted-liquidity-mass",
  title: "Decayed time-weighted size at one price",
  params: [
    priceParam(99),
    param(
      "half",
      "h",
      "Half-life",
      1,
      [0.1, 3600, 0.1],
      "s",
      "Time for an observation to lose half its weight.",
      "Longer memory.",
    ),
    param(
      "output",
      "o",
      "Output: 0 time average, 1 snapshot sum",
      0,
      [0, 1, 1],
      "none",
      "Time-weighted average, or the sum over received books.",
      "Shows the feed-dependent sum.",
    ),
  ],
  init: () => ({ d: null, t: 0, i: 0, w: 0, n: 0 }),
  step(state, event, { price, half, output }) {
    const decay = 2 ** (-(event.t - state.t) / 1000 / half);
    // A gap discards the interval since the last book: age, but no exposure.
    const known = state.d !== null && event.kind !== "gap";
    const gain = known ? (half / Math.LN2) * (1 - decay) : 0;
    const next: Remembered = {
      d: state.d,
      t: event.t,
      i: state.i * decay + (state.d ?? 0) * gain,
      w: state.w * decay + gain,
      n: state.n,
    };
    if (event.kind === "gap") next.d = null;
    if (event.kind === "book") {
      next.d = displayedAt(event.bids, price, "bid");
      next.n += next.d ?? 0;
    }
    const mean = next.w > 0 ? next.i / next.w : null;
    return {
      state: next,
      value: output === 1 ? next.n : mean,
      vars: {
        heldSize: next.d,
        weightedSize: next.i,
        weight: next.w,
        mean,
        snapshotSum: next.n,
      },
    };
  },
  example: {
    events: [
      snap(0, [[99, 10]]),
      snap(1000, [[99, 30]]),
      { kind: "timer", t: 2000 },
    ],
    params: { price: 99, half: 1, output: 0 },
    values: [null, 10, 70 / 3],
  },
};

type Persist = { d: number | null; t: number; above: number; seen: number };
const persistence: StreamDemo<Persist> = {
  kind: "stream",
  id: ID + "wall-persistence",
  title: "Share of observed time a price held a large size",
  params: [
    priceParam(99),
    param(
      "floor",
      "\\theta",
      "Size floor",
      15,
      [1, 1000, 1],
      "units",
      "Size that counts as a wall.",
      "Less time qualifies.",
    ),
  ],
  init: () => ({ d: null, t: 0, above: 0, seen: 0 }),
  step(state, event, { price, floor }) {
    const dt = state.d === null || event.kind === "gap" ? 0 : event.t - state.t;
    const next: Persist = {
      d: state.d,
      t: event.t,
      seen: state.seen + dt,
      above: state.above + ((state.d ?? 0) >= floor ? dt : 0),
    };
    if (event.kind === "gap") next.d = null;
    if (event.kind === "book") next.d = displayedAt(event.bids, price, "bid");
    return {
      state: next,
      value: next.seen > 0 ? next.above / next.seen : null,
      vars: { heldSize: next.d, aboveMs: next.above, observedMs: next.seen },
    };
  },
  example: {
    events: [
      snap(0, [[99, 20]]),
      snap(1000, [[99, 5]]),
      snap(3000, [[99, 30]]),
      { kind: "timer", t: 4000 },
    ],
    params: { price: 99, floor: 15 },
    values: [null, 1, 1 / 3, 0.5],
  },
};

type Pull = { track: Track; near: boolean; total: number; seen: boolean };
const withdrawal: StreamDemo<Pull> = {
  kind: "stream",
  id: ID + "withdrawal-ahead-of-price",
  title: "Net removal at a bid while price is close to it",
  params: [
    priceParam(98),
    param(
      "near",
      "d",
      "Proximity",
      2,
      [0, 50, 1],
      "ticks",
      "Transitions count when the best bid starts this close above the price.",
      "Counts removal from further away.",
    ),
  ],
  init: () => ({ track: emptyTrack, near: false, total: 0, seen: false }),
  step(state, event, { price, near }) {
    const { state: t, transition } = track(state.track, event, price);
    const next: Pull = { ...state, track: t };
    let net: number | null = null;
    if (transition) {
      net = transition.net;
      next.seen = true;
      if (state.near) next.total += Math.max(-net, 0);
    }
    if (event.kind === "gap") next.near = false;
    if (event.kind === "book") {
      const top = best(event.bids, "bid");
      next.near = top !== null && top >= price && top - price <= near;
    }
    return {
      state: next,
      value: next.seen ? next.total : null,
      vars: {
        net,
        countsNext: next.near ? "yes" : "no",
        withdrawn: next.total,
      },
    };
  },
  example: {
    events: [
      snap(0, [
        [100, 5],
        [98, 20],
      ]),
      snap(100, [
        [100, 5],
        [98, 14],
      ]),
      snap(200, [
        [99, 3],
        [98, 10],
      ]),
      { kind: "trade", t: 250, price: 98, qty: 4, side: -1 },
      snap(300, [[98, 2]]),
    ],
    params: { price: 98, near: 2 },
    values: [null, 6, 10, 10, 14],
  },
};

export const demos: Demo[] = [
  mass,
  weighted,
  remembered,
  largest,
  nearest,
  persistence,
  shelf,
  withdrawal,
];
