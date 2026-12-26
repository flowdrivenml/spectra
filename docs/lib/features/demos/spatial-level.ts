// Per-level history demonstrations.
import type { Demo } from "../types";
import {
  best,
  bucketOf,
  emptyTrack,
  midOf,
  track,
  type Track,
} from "./spatial-state";
import {
  bids,
  buy,
  option,
  priceParam,
  sell,
  streamDemo,
} from "./spatial-stream";

type Churn = { level: Track; p: number; w: number; e: number; seen: boolean };
const churn: Churn = { level: emptyTrack, p: 0, w: 0, e: 0, seen: false };

/** Two venues end with the same book after different histories. */
const history = streamDemo<{ A: Churn; B: Churn }>(
  "spatial/cumulative-liquidity-history",
  "Same final book, different observed history",
  [
    option(
      "venue",
      "Book",
      1,
      0,
      1,
      1,
      "0 is the quiet book A, 1 the busy book B",
    ),
    priceParam,
  ],
  [
    bids(0, [[99, 10]]),
    bids(0, [[99, 10]], [[101, 20]], "B"),
    bids(40, [[99, 30]], [[101, 20]], "B"),
    bids(90, [[99, 10]], [[101, 20]], "B"),
    sell(100, 6, 99, "B"),
    bids(120, [[99, 4]], [[101, 20]], "B"),
    bids(160, [[99, 10]], [[101, 20]], "B"),
    bids(200, [[99, 10]]),
    bids(200, [[99, 10]], [[101, 20]], "B"),
  ],
  [null, 0, 20, 40, 40, 40, 46, 46, 46],
  () => ({ A: churn, B: churn }),
  (state, event, params) => {
    let next = state;
    if (event.kind !== "timer") {
      const venue = event.venue ?? "A";
      if (event.kind === "gap")
        next = { ...state, [venue]: { ...state[venue], level: emptyTrack } };
      else {
        const s = state[venue];
        const { state: level, transition } = track(
          s.level,
          event,
          params.price,
        );
        const net = transition?.net ?? 0;
        next = {
          ...state,
          [venue]: {
            level,
            p: s.p + Math.max(net, 0),
            w: s.w + Math.max(-net, 0),
            e: s.e + (transition?.executed ?? 0),
            seen: s.seen || level.d !== null,
          },
        };
      }
    }
    const s = next[params.venue ? "B" : "A"];
    return {
      state: next,
      value: s.seen ? s.p + s.w : null,
      vars: {
        displayed: s.level.d,
        additionsAtLeast: s.p,
        reductionsAtLeast: s.w,
        executed: s.e,
      },
    };
  },
);

type Episode = {
  t: number | null;
  d: number | null;
  birth: number | null;
  emptied: number | null;
  episodes: number;
  occupied: number;
  observed: number;
};
const unknown: Episode = {
  t: null,
  d: null,
  birth: null,
  emptied: null,
  episodes: 0,
  occupied: 0,
  observed: 0,
};

const episodeEvents = [
  bids(0, [
    [99, 5],
    [98, 1],
  ]),
  bids(100, [
    [99, 0],
    [98, 1],
  ]),
  bids(300, [
    [99, 7],
    [98, 1],
  ]),
  bids(700, [
    [99, 2],
    [98, 1],
  ]),
  bids(900, [[98, 1]]),
  bids(1000, [
    [99, 3],
    [98, 1],
  ]),
  bids(
    1100,
    [
      [101, 4],
      [100, 2],
    ],
    [[102, 5]],
  ),
];

function episodes(
  id: string,
  title: string,
  output: "life" | "occupancy",
  values: (number | null)[],
) {
  return streamDemo<Episode>(
    id,
    title,
    [priceParam],
    episodeEvents,
    values,
    () => unknown,
    (state, event, params) => {
      let next = state;
      let life: number | null = null;
      let censoring = "open";
      let dormant: number | null = null;
      if (event.kind === "gap")
        next = {
          ...unknown,
          occupied: state.occupied,
          observed: state.observed,
        };
      else if (event.kind === "book" || event.kind === "timer") {
        const d =
          event.kind === "timer"
            ? state.d
            : track(emptyTrack, event, params.price).state.d;
        const known = state.d !== null && state.t !== null;
        const dt = known ? event.t - state.t! : 0;
        const occupied = state.occupied + (known && state.d! > 0 ? dt : 0);
        const observed = state.observed + dt;
        let { birth, emptied, episodes } = state;
        if (d === null) {
          censoring = "out of coverage";
          birth = emptied = null;
        } else if (state.d === 0 && d > 0) {
          birth = event.t;
          dormant = emptied === null ? null : event.t - emptied;
          episodes += 1;
        } else if (state.d !== null && state.d > 0 && d === 0) {
          life = birth === null ? null : event.t - birth;
          censoring = birth === null ? "start unknown" : "complete";
          birth = null;
          emptied = event.t;
        }
        next = { t: event.t, d, birth, emptied, episodes, occupied, observed };
      }
      const value =
        output === "life"
          ? life
          : next.observed
            ? next.occupied / next.observed
            : null;
      return {
        state: next,
        value,
        vars: {
          displayed: next.d,
          status: censoring,
          births: next.episodes,
          dormantMs: dormant,
          occupiedMs: next.occupied,
          observedMs: next.observed,
        },
      };
    },
  );
}

type Stats = { t: number | null; d: number; T: number; s1: number; s2: number };
const noStats: Stats = { t: null, d: 0, T: 0, s1: 0, s2: 0 };

const variability = streamDemo<Stats>(
  "spatial/liquidity-variability",
  "Time-weighted coefficient of variation at one price",
  [priceParam],
  [
    bids(0, [[99, 10]]),
    bids(100, [[99, 30]]),
    bids(200, [[99, 10]]),
    bids(400, [[99, 10]]),
  ],
  [null, 0, 0.5, Math.sqrt(75) / 15],
  () => noStats,
  (state, event, params) => {
    let next = state;
    if (event.kind === "gap") next = { ...state, t: null };
    else if (event.kind === "book") {
      const d = track(emptyTrack, event, params.price).state.d;
      const dt = state.t === null ? 0 : event.t - state.t;
      next = {
        t: d === null ? null : event.t,
        d: d ?? 0,
        T: state.T + dt,
        s1: state.s1 + state.d * dt,
        s2: state.s2 + state.d * state.d * dt,
      };
    }
    const mean = next.T ? next.s1 / next.T : null;
    const variance =
      mean === null ? null : Math.max(next.s2 / next.T - mean * mean, 0);
    return {
      state: next,
      value: mean ? Math.sqrt(variance!) / mean : null,
      vars: { mean, variance },
    };
  },
);

type Memory = { t: number | null; d: number; m: number; w: number };
const noMemory: Memory = { t: null, d: 0, m: 0, w: 0 };

const memory = streamDemo<Memory>(
  "spatial/multi-scale-liquidity-memory",
  "Decayed time-average of displayed size at one price",
  [
    priceParam,
    option("h", "Half-life", 1, 0.25, 10, 0.25, "Memory half-life", "s"),
  ],
  [bids(0, [[99, 10]]), bids(1000, [[99, 30]]), bids(2000, [[99, 30]])],
  [null, 10, 70 / 3],
  () => noMemory,
  (state, event, params) => {
    let next = state;
    if (event.kind === "gap") next = { ...state, t: null };
    else if (event.kind === "book" || event.kind === "timer") {
      const d =
        event.kind === "timer"
          ? state.t === null
            ? null
            : state.d
          : track(emptyTrack, event, params.price).state.d;
      const dt = state.t === null ? 0 : (event.t - state.t) / 1000;
      const g = 2 ** (-dt / params.h);
      next = {
        t: d === null ? null : event.t,
        d: d ?? 0,
        m: g * state.m + (1 - g) * state.d,
        w: g * state.w + (dt ? 1 - g : 0),
      };
    }
    return {
      state: next,
      value: next.w ? next.m / next.w : null,
      vars: { numerator: next.m, weight: next.w },
    };
  },
);

type Area = { t: number | null; d: number; area: number; span: number };
const noArea: Area = { t: null, d: 0, area: 0, span: 0 };

const twd = streamDemo<Area>(
  "spatial/time-weighted-depth",
  "Time-weighted visible bid depth",
  [],
  [
    bids(0, [[99, 10]]),
    bids(100, [[99, 30]]),
    bids(200, [[99, 10]]),
    bids(1000, [[99, 10]]),
  ],
  [null, 10, 20, 12],
  () => noArea,
  (state, event) => {
    let next = state;
    // A gap stops the integral; earlier observed time is kept.
    if (event.kind === "gap") next = { ...state, t: null };
    else if (
      event.kind === "book" ||
      (event.kind === "timer" && state.t !== null)
    ) {
      const d =
        event.kind === "book"
          ? event.bids.reduce((a, [, q]) => a + q, 0)
          : state.d;
      const dt = state.t === null ? 0 : event.t - state.t;
      next = {
        t: event.t,
        d,
        area: state.area + state.d * dt,
        span: state.span + dt,
      };
    }
    return {
      state: next,
      value: next.span ? next.area / next.span : null,
      vars: { integral: next.area, observedMs: next.span },
    };
  },
);

type Projection = { mid: number | null; volume: Record<string, number> };
const reprojection = streamDemo<Projection>(
  "spatial/reprojection",
  "Exact accumulation against repeated relative reallocation",
  [
    option(
      "method",
      "Method",
      0,
      0,
      1,
      1,
      "0 project from exact ticks, 1 reallocate on each mid change",
    ),
    option(
      "w",
      "Bucket width",
      4,
      1,
      8,
      1,
      "Ticks per relative bucket",
      "ticks",
    ),
  ],
  [
    bids(0, [[99, 5]], [[101, 5]]),
    buy(10, 10),
    bids(20, [[100, 5]], [[102, 5]]),
    bids(30, [[101, 5]], [[103, 5]]),
    bids(40, [[102, 5]], [[104, 5]]),
    bids(50, [[103, 5]], [[105, 5]]),
  ],
  [0, 10, 10, 0, 0, 0],
  () => ({ mid: null, volume: {} }),
  (state, event, p) => {
    let next = state;
    if (event.kind === "gap") next = { mid: null, volume: {} };
    else if (event.kind === "trade" && state.mid !== null) {
      const key = p.method
        ? bucketOf(event.price, state.mid, p.w)
        : event.price;
      next = {
        ...state,
        volume: {
          ...state.volume,
          [key]: (state.volume[key] ?? 0) + event.qty,
        },
      };
    } else if (event.kind === "book") {
      const mid = midOf(event.bids, event.asks);
      if (mid !== null) {
        let volume = state.volume;
        if (p.method && state.mid !== null && mid !== state.mid) {
          volume = {};
          for (const [k, v] of Object.entries(state.volume)) {
            const centre = state.mid + (Number(k) + 0.5) * p.w;
            const j = bucketOf(centre, mid, p.w);
            volume[j] = (volume[j] ?? 0) + v;
          }
        }
        next = { mid, volume };
      }
    }
    let value: number | null = null;
    if (next.mid !== null) {
      value = 0;
      for (const [k, v] of Object.entries(next.volume))
        if ((p.method ? Number(k) : bucketOf(Number(k), next.mid, p.w)) === 0)
          value += v;
    }
    return {
      state: next,
      value,
      vars: {
        mid: next.mid,
        state: Object.entries(next.volume)
          .map(([k, v]) => `${k}:${v}`)
          .join(" "),
      },
    };
  },
);

type Shape = { com: number; mid: number; share: Record<number, number> } | null;
const migration = streamDemo<Shape>(
  "spatial/liquidity-migration",
  "Movement of the bid depth centre of mass",
  [],
  [
    bids(
      0,
      [
        [99, 10],
        [98, 10],
      ],
      [[101, 5]],
    ),
    bids(
      100,
      [
        [100, 10],
        [99, 10],
      ],
      [[102, 5]],
    ),
  ],
  [null, 1],
  () => null,
  (state, event) => {
    if (event.kind === "gap") return { state: null, value: null, vars: {} };
    if (event.kind !== "book") return { state, value: null, vars: {} };
    const mass = event.bids.reduce((a, [, q]) => a + q, 0);
    const mid = midOf(event.bids, event.asks);
    if (!mass || mid === null || best(event.bids, "bid") === null)
      return { state: null, value: null, vars: {} };
    const share: Record<number, number> = {};
    let com = 0;
    for (const [price, q] of event.bids) {
      share[price] = (share[price] ?? 0) + q / mass;
      com += (price * q) / mass;
    }
    let w1: number | null = null;
    if (state) {
      const prices = [...Object.keys(share), ...Object.keys(state.share)].map(
        Number,
      );
      let gap = 0;
      w1 = 0;
      for (let x = Math.min(...prices); x < Math.max(...prices); x++) {
        gap += (share[x] ?? 0) - (state.share[x] ?? 0);
        w1 += Math.abs(gap);
      }
    }
    return {
      state: { com, mid, share },
      value: state ? com - state.com : null,
      vars: {
        centre: com,
        relativeShift: state ? com - mid - (state.com - state.mid) : null,
        wasserstein1: w1,
      },
    };
  },
);

type ByPrice = Record<number, { n: number; w: number }>;
const spreadByPrice = streamDemo<ByPrice>(
  "spatial/spread-by-price",
  "Spread remembered by mid-price bucket",
  [
    option(
      "variant",
      "Recursion",
      1,
      0,
      1,
      1,
      "0 basic formulation, 1 ratio of decayed sums",
    ),
    option("h", "Half-life", 1, 1, 20, 1, "In samples", "samples"),
    option("w", "Bucket width", 4, 1, 10, 1, "Ticks per bucket", "ticks"),
  ],
  [bids(0, [[99, 5]]), bids(1000, [[99, 5]])],
  [2, 2],
  () => ({}),
  (state, event, p) => {
    if (event.kind === "gap") return { state: {}, value: null, vars: {} };
    if (event.kind !== "book") return { state, value: null, vars: {} };
    const b = best(event.bids, "bid");
    const mid = midOf(event.bids, event.asks);
    if (b === null || mid === null) return { state, value: null, vars: {} };
    const spread = 2 * (mid - b);
    const here = bucketOf(mid, 0, p.w);
    const g = 2 ** (-1 / p.h);
    const next: ByPrice = {};
    for (const key of new Set([...Object.keys(state).map(Number), here])) {
      const s = state[key] ?? { n: 0, w: 0 };
      const hit = key === here ? 1 : 0;
      next[key] = {
        n: g * s.n + hit * (p.variant ? 1 : 1 - g) * spread,
        w: p.variant ? g * s.w + hit : 1,
      };
    }
    return {
      state: next,
      value: next[here].n / next[here].w,
      vars: {
        bucket: here,
        spread,
        numerator: next[here].n,
        weight: next[here].w,
      },
    };
  },
);

export const levelDemos: Demo[] = [
  history,
  episodes(
    "spatial/observed-lifetime",
    "Observed occupancy episodes at one price",
    "life",
    [null, null, null, null, 600, null, null],
  ),
  episodes(
    "spatial/level-occupancy",
    "Occupied share of observed time",
    "occupancy",
    [null, 1, 1 / 3, 5 / 7, 7 / 9, 0.7, 8 / 11],
  ),
  variability,
  memory,
  twd,
  reprojection,
  migration,
  spreadByPrice,
];
