// Support and resistance demonstrations: foundations, execution memory and
// volume profiles. Website demonstration code only.
import type { MarketEvent, ParamSpec } from "../../sampling/types";
import {
  addTrade,
  advance,
  bucket,
  createMemory,
  decayFactor,
  markGap,
  read,
  rows,
  type SpatialMemory,
} from "../spatial-memory";
import type {
  Demo,
  Level,
  Output,
  Params,
  Profile,
  SequenceDemo,
  SpatialDemo,
  StreamDemo,
} from "../types";

const undefinedOutput = (): Output => ({ value: null, vars: {} });
const id = (slug: string) => "support-resistance/" + slug;

const param = (
  key: string,
  symbol: string,
  label: string,
  value: number,
  min: number,
  max: number,
  step: number,
  unit: string,
  meaning: string,
  raising = "See the specification page.",
): ParamSpec => ({
  key,
  symbol,
  label,
  type: Number.isInteger(step) ? "integer" : "number",
  min,
  max,
  step,
  default: value,
  unit,
  meaning,
  raising,
});

const trade = (
  t: number,
  price: number,
  qty: number,
  side: 1 | -1 | 0,
): MarketEvent => ({ kind: "trade", t, price, qty, side });
const book = (t: number, bid: number[], ask: number[]): MarketEvent => ({
  kind: "book",
  t,
  bids: bid.length ? [[bid[0], bid[1]]] : [],
  asks: ask.length ? [[ask[0], ask[1]]] : [],
});
const timer = (t: number): MarketEvent => ({ kind: "timer", t });

const halfLife = param(
  "h",
  "h",
  "Half-life",
  60000,
  1000,
  3600000,
  1000,
  "ms",
  "Time for stored mass to halve.",
  "Older executions keep more weight.",
);
const level = param(
  "level",
  "p",
  "Watched price (0: latest trade price)",
  0,
  0,
  2000,
  1,
  "ticks",
  "The price level whose state is reported.",
);

// ---------------------------------------------------------------------------
// Exact lazy-decay execution memory
// ---------------------------------------------------------------------------

type ExecState = { memory: SpatialMemory; last: number | null };

function observe(state: ExecState, e: MarketEvent): ExecState {
  if (e.kind === "trade")
    return {
      memory: addTrade(state.memory, {
        at: e.t,
        price: e.price,
        qty: e.qty,
        side: e.side,
      }),
      last: e.price,
    };
  if (e.kind === "gap")
    return { memory: markGap(state.memory, e.t), last: state.last };
  return { memory: advance(state.memory, e.t), last: state.last };
}

const executionMemory: StreamDemo<ExecState> = {
  id: id("execution-memory"),
  kind: "stream",
  title: "Decayed aggressive buy and sell mass at one price",
  params: [halfLife, level],
  init: (p) => ({ memory: createMemory(p.h), last: null }),
  step(state, e, p) {
    const next = observe(state, e);
    const price = p.level || next.last;
    if (price === null) return { state: next, ...undefinedOutput() };
    const { b, s, u } = read(next.memory, price);
    return {
      state: next,
      value: s,
      vars: {
        price,
        B: b,
        S: s,
        U: u,
        V: b + s,
        delta: b - s,
        imbalance: b + s > 0 ? (b - s) / (b + s) : null,
        "gap seen": next.memory.gapAt === null ? "no" : "yes (lower bound)",
      },
    };
  },
  example: {
    events: [
      trade(0, 99, 4, 1),
      trade(0, 99, 12, -1),
      trade(0, 101, 9, 1),
      trade(0, 101, 3, -1),
      timer(60000),
      trade(60000, 99, 2, -1),
      trade(60000, 99, 3, -1),
    ],
    params: { h: 60000, level: 99 },
    values: [0, 12, 12, 12, 6, 8, 11],
  },
};

// ---------------------------------------------------------------------------
// Memory policies
// ---------------------------------------------------------------------------

type PolicyState = {
  memory: SpatialMemory;
  volume: number;
  now: number;
  recent: [t: number, price: number, qty: number][];
  last: number | null;
};

/** 1 cumulative, 2 physical-time decay, 3 volume-clock decay, 4 rolling. */
function policyDemo(
  slug: string,
  title: string,
  policy: number | null,
  params: ParamSpec[],
  events: MarketEvent[],
  exampleParams: Params,
  values: number[],
): StreamDemo<PolicyState> {
  const chosen = (p: Params) => policy ?? p.policy;
  return {
    id: id(slug),
    kind: "stream",
    title,
    params,
    init: (p) => ({
      memory: createMemory(
        chosen(p) === 2 ? p.h : chosen(p) === 3 ? p.hv : null,
      ),
      volume: 0,
      now: 0,
      recent: [],
      last: null,
    }),
    step(state, e, p) {
      const kind = chosen(p);
      let { memory, volume, recent, last } = state;
      const now = e.t;
      if (e.kind === "trade") {
        volume += e.qty;
        last = e.price;
        // The volume clock includes the arriving trade, so it enters undecayed.
        memory = addTrade(memory, {
          at: kind === 3 ? volume : now,
          price: e.price,
          qty: e.qty,
          side: e.side,
        });
        if (kind === 4) recent = [...recent, [now, e.price, e.qty]];
      } else if (kind !== 3) memory = advance(memory, now);
      if (kind === 4) recent = recent.filter(([t]) => t > now - p.W);
      const next = { memory, volume, now, recent, last };
      const price = p.level || last;
      if (price === null) return { state: next, ...undefinedOutput() };
      let value: number;
      if (kind === 4)
        value = recent.reduce((a, r) => a + (r[1] === price ? r[2] : 0), 0);
      else {
        const c = read(memory, price);
        value = c.b + c.s + c.u;
      }
      return {
        state: next,
        value,
        vars: { price, mass: value, "traded volume so far": volume },
      };
    },
    example: { events, params: exampleParams, values },
  };
}

const policyEvents: MarketEvent[] = [
  trade(0, 100, 8, 1),
  timer(60000),
  trade(60000, 100, 4, -1),
  timer(180000),
];
const windowParam = param(
  "W",
  "W",
  "Window length",
  120000,
  1000,
  3600000,
  1000,
  "ms",
  "Trades older than this are removed (half-open window).",
);
const volumeHalfLife = param(
  "hv",
  "h_V",
  "Volume half-life",
  4,
  1,
  10000,
  1,
  "volume units",
  "Traded volume after which stored mass halves.",
);

const memoryPolicies = policyDemo(
  "decay-and-memory",
  "One price under four memory policies",
  null,
  [
    param(
      "policy",
      "π",
      "Policy: 1 cumulative, 2 time decay, 3 volume decay, 4 rolling",
      2,
      1,
      4,
      1,
      "none",
      "Which memory rule is applied.",
    ),
    halfLife,
    volumeHalfLife,
    windowParam,
    level,
  ],
  policyEvents,
  { policy: 2, h: 60000, hv: 4, W: 120000, level: 100 },
  [8, 4, 8, 2],
);

const cumulativeProfile = policyDemo(
  "historical-volume-profile",
  "Cumulative volume at one price",
  1,
  [level],
  policyEvents,
  { level: 100 },
  [8, 8, 12, 12],
);
const exponentialProfile = policyDemo(
  "exponential-volume-profile",
  "Exponentially decayed volume at one price",
  2,
  [halfLife, level],
  policyEvents,
  { h: 60000, level: 100 },
  [8, 4, 8, 2],
);
const rollingProfile = policyDemo(
  "rolling-volume-profile",
  "Rolling-window volume at one price",
  4,
  [windowParam, level],
  policyEvents,
  { W: 120000, level: 100 },
  [8, 8, 12, 0],
);

// ---------------------------------------------------------------------------
// Reference price
// ---------------------------------------------------------------------------

type RefState = { bid: number[]; ask: number[]; last: number | null };

const referencePrice: StreamDemo<RefState> = {
  id: id("reference-price"),
  kind: "stream",
  title: "Three reference prices on one stream",
  params: [
    param(
      "choice",
      "r",
      "Reference: 1 mid, 2 last trade, 3 size-weighted mid",
      1,
      1,
      3,
      1,
      "none",
      "Which price separates below from above.",
    ),
  ],
  init: () => ({ bid: [], ask: [], last: null }),
  step(state, e, p) {
    let next = state;
    if (e.kind === "trade") next = { ...state, last: e.price };
    else if (e.kind === "book")
      next = {
        ...state,
        bid: e.bids[0] ? [...e.bids[0]] : [],
        ask: e.asks[0] ? [...e.asks[0]] : [],
      };
    else if (e.kind === "gap") next = { bid: [], ask: [], last: null };
    const { bid, ask, last } = next;
    const ok = bid.length > 0 && ask.length > 0 && bid[0] < ask[0];
    const mid = ok ? (bid[0] + ask[0]) / 2 : null;
    const weighted = ok
      ? (ask[0] * bid[1] + bid[0] * ask[1]) / (bid[1] + ask[1])
      : null;
    return {
      state: next,
      value: [mid, last, weighted][p.choice - 1],
      vars: { mid, "last trade": last, "size-weighted mid": weighted },
    };
  },
  example: {
    events: [
      book(0, [99, 3], [101, 9]),
      trade(10, 101, 2, 1),
      book(20, [99, 3], []),
      book(30, [101, 5], [103, 5]),
    ],
    params: { choice: 1 },
    values: [100, 100, null, 102],
  },
};

// ---------------------------------------------------------------------------
// Absorbed aggressive volume (response-gated)
// ---------------------------------------------------------------------------

type AbsorbState = {
  memory: SpatialMemory;
  mid: number | null;
  pending: { t: number; price: number; qty: number; mid: number }[];
};

/** side -1: absorbed selling below the mid; side 1: absorbed buying above. */
function absorbed(
  slug: string,
  title: string,
  side: 1 | -1,
  events: MarketEvent[],
  values: (number | null)[],
): StreamDemo<AbsorbState> {
  return {
    id: id(slug),
    kind: "stream",
    title,
    params: [
      halfLife,
      param(
        "kappa",
        "κ",
        "Response scale",
        2,
        0.25,
        20,
        0.25,
        "ticks",
        "Adverse mid movement that reduces the gate to 1/e.",
        "Larger moves still count as absorbed.",
      ),
    ],
    init: (p) => ({ memory: createMemory(p.h), mid: null, pending: [] }),
    step(state, e, p) {
      let { memory, mid, pending } = state;
      const added: number[] = [];
      if (e.kind === "trade") {
        memory = advance(memory, e.t);
        if (e.side === side && mid !== null)
          pending = [...pending, { t: e.t, price: e.price, qty: e.qty, mid }];
      } else if (e.kind === "book") {
        const b = e.bids[0]?.[0];
        const a = e.asks[0]?.[0];
        mid = b !== undefined && a !== undefined && b < a ? (b + a) / 2 : null;
        memory = advance(memory, e.t);
        if (mid !== null) {
          for (const x of pending) {
            const gate = Math.exp(-Math.max(0, side * (mid - x.mid)) / p.kappa);
            added.push(gate);
            const qty = x.qty * gate * decayFactor(e.t - x.t, p.h);
            // A gate or decay that underflows to zero adds nothing.
            if (qty > 0)
              memory = addTrade(memory, {
                at: e.t,
                price: x.price,
                qty,
                side,
              });
          }
          pending = [];
        }
      } else if (e.kind === "gap") {
        memory = markGap(memory, e.t);
        [mid, pending] = [null, []];
      } else memory = advance(memory, e.t);
      const value =
        mid === null
          ? null
          : rows(memory)
              .filter((r) => side * (r.price - mid!) > 0)
              .reduce((sum, r) => sum + (side === 1 ? r.b : r.s), 0);
      return {
        state: { memory, mid, pending },
        value,
        vars: {
          mid,
          "pending trades": pending.length,
          "gates applied now": added.length ? added.join(", ") : "none",
        },
      };
    },
    example: { events, params: { h: 60000, kappa: 2 }, values },
  };
}

const absorbedSelling = absorbed(
  "absorbed-selling-support",
  "Response-gated selling below the mid",
  -1,
  [
    book(0, [99, 20], [101, 20]),
    trade(0, 99, 10, -1),
    book(0, [99, 20], [101, 20]),
    trade(0, 99, 8, -1),
    book(0, [97, 20], [99, 20]),
    book(0, [99, 20], [101, 20]),
  ],
  [0, 0, 10, 10, 0, 10 + 8 * Math.exp(-1)],
);
const absorbedBuying = absorbed(
  "absorbed-buying-resistance",
  "Response-gated buying above the mid",
  1,
  [
    book(0, [99, 20], [101, 20]),
    trade(0, 101, 10, 1),
    book(0, [99, 20], [101, 20]),
    trade(0, 101, 8, 1),
    book(0, [101, 20], [103, 20]),
    book(0, [99, 20], [101, 20]),
  ],
  [0, 0, 10, 10, 0, 10 + 8 * Math.exp(-1)],
);

// ---------------------------------------------------------------------------
// Snapshot projections of a historical buy/sell map
// ---------------------------------------------------------------------------

const row = (price: number, buy: number, sell: number): Level => ({
  price,
  buy,
  sell,
});

/** One invented snapshot of decayed execution mass; reference price 103. */
export const history: Profile = {
  levels: [
    row(97, 2, 8),
    row(98, 6, 14),
    row(99, 4, 12),
    row(100, 1, 1),
    row(101, 9, 3),
    row(102, 0, 0),
    row(103, 5, 5),
    row(104, 3, 1),
    row(105, 0, 0),
    row(106, 0, 0),
    row(107, 15, 7),
    row(108, 8, 2),
  ],
  close: 103,
};

const total = (l: Level) => l.buy + l.sell;
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

/** Dense ladder from the lowest to the highest listed price. */
export function ladder(profile: Profile): Level[] {
  const byPrice = new Map<number, Level>();
  for (const l of profile.levels) {
    const old = byPrice.get(l.price);
    byPrice.set(l.price, {
      price: l.price,
      buy: (old?.buy ?? 0) + l.buy,
      sell: (old?.sell ?? 0) + l.sell,
    });
  }
  const prices = [...byPrice.keys()];
  if (!prices.length) return [];
  const out: Level[] = [];
  for (let p = Math.min(...prices); p <= Math.max(...prices); p++)
    out.push(byPrice.get(p) ?? row(p, 0, 0));
  return out;
}

type Result = ReturnType<SpatialDemo["compute"]>;

function spatial(
  slug: string,
  title: string,
  params: ParamSpec[],
  compute: (profile: Profile, p: Params) => Result,
  value: number | null,
  exampleParams: Params = {},
): SpatialDemo {
  return {
    id: id(slug),
    kind: "spatial",
    title,
    params,
    compute,
    example: {
      profile: history,
      params: {
        ...Object.fromEntries(params.map((p) => [p.key, p.default])),
        ...exampleParams,
      },
      value,
    },
  };
}

const range = param(
  "k",
  "k",
  "Region half-width",
  5,
  1,
  20,
  1,
  "ticks",
  "Levels strictly above or below the reference that are included.",
);
const halfDistance = param(
  "d",
  "δ",
  "Half-distance",
  2,
  0.5,
  20,
  0.5,
  "ticks",
  "Distance at which the weight halves.",
  "Far levels count for more.",
);

/** Weighted sum of one side of the map on one side of the reference. */
export function regional(
  profile: Profile,
  quantity: (l: Level) => number,
  where: 1 | -1,
  k: number,
  halfDistanceTicks: number | null,
): number | null {
  if (!Number.isFinite(profile.close)) return null;
  return sum(
    profile.levels.map((l) => {
      const d = (l.price - profile.close) * where;
      if (!(d > 0 && d <= k)) return 0;
      return (
        quantity(l) *
        (halfDistanceTicks === null ? 1 : 2 ** (-d / halfDistanceTicks))
      );
    }),
  );
}

const weighted = (
  slug: string,
  title: string,
  quantity: (l: Level) => number,
  where: 1 | -1,
  value: number,
) =>
  spatial(
    slug,
    title,
    [range, halfDistance],
    (profile, p) => {
      const v = regional(profile, quantity, where, p.k, p.d);
      return {
        value: v,
        vars: {
          reference: profile.close,
          unweighted: regional(profile, quantity, where, p.k, null),
          weighted: v,
        },
        perLevel: profile.levels.map((l) => {
          const d = (l.price - profile.close) * where;
          return d > 0 && d <= p.k ? quantity(l) * 2 ** (-d / p.d) : 0;
        }),
      };
    },
    value,
  );

const buyingSupport = weighted(
  "directional-buying-support",
  "Distance-weighted buying below the reference",
  (l) => l.buy,
  -1,
  9 * 0.5 + 2 ** -1.5 + 4 * 0.25 + 6 * 2 ** -2.5,
);
const sellingResistance = weighted(
  "directional-selling-resistance",
  "Distance-weighted selling above the reference",
  (l) => l.sell,
  1,
  2 ** -0.5 + 7 * 0.25 + 2 * 2 ** -2.5,
);

function ratio(r: number | null, s: number | null): number | null {
  return r === null || s === null || s === 0 ? null : r / s;
}

const originalMasses = spatial(
  "original-footprint-masses",
  "Original resistance and support masses",
  [range],
  (profile, p) => {
    const resist = regional(profile, (l) => l.buy, 1, p.k, null);
    const support = regional(profile, (l) => l.sell, -1, p.k, null);
    return {
      value: ratio(resist, support),
      vars: {
        "ResistMass (ask volume above)": resist,
        "SupportMass (bid volume below)": support,
      },
    };
  },
  26 / 30,
);

const interpretation = spatial(
  "directional-interpretation",
  "Same map, three readings of resistance over support",
  [
    range,
    param(
      "reading",
      "H",
      "Reading: 1 original footprint, 2 returning interest, 3 unsigned",
      1,
      1,
      3,
      1,
      "none",
      "Which side of the map stands for resistance and for support.",
    ),
  ],
  (profile, p) => {
    const above = [(l: Level) => l.buy, (l: Level) => l.sell, total];
    const below = [(l: Level) => l.sell, (l: Level) => l.buy, total];
    const r = regional(profile, above[p.reading - 1], 1, p.k, null);
    const s = regional(profile, below[p.reading - 1], -1, p.k, null);
    return {
      value: ratio(r, s),
      vars: { "resistance mass": r, "support mass": s },
    };
  },
  26 / 30,
);

const positioning = spatial(
  "participant-positioning",
  "Share of overhang: buying above against selling below",
  [range],
  (profile, p) => {
    const above = regional(profile, (l) => l.buy, 1, p.k, null);
    const below = regional(profile, (l) => l.sell, -1, p.k, null);
    const both = (above ?? 0) + (below ?? 0);
    return {
      value: above === null || both === 0 ? null : above / both,
      vars: { "bought above": above, "sold below": below },
    };
  },
  26 / 56,
);

// ---------------------------------------------------------------------------
// Volume profile reductions
// ---------------------------------------------------------------------------

/** Lowest-index maximum; ties: nearest the reference, then the lower price. */
export function pointOfControl(levels: Level[], reference: number) {
  let best: Level | null = null;
  for (const l of levels) {
    if (total(l) <= 0) continue;
    if (
      !best ||
      total(l) > total(best) ||
      (total(l) === total(best) &&
        Math.abs(l.price - reference) < Math.abs(best.price - reference))
    )
      best = l;
  }
  return best;
}

const poc = spatial(
  "point-of-control",
  "Point of control",
  [],
  (profile) => {
    const best = pointOfControl(ladder(profile), profile.close);
    return {
      value: best?.price ?? null,
      vars: { "volume at POC": best ? total(best) : null },
    };
  },
  107,
);

/** Contiguous expansion from the point of control to a volume fraction. */
export function valueArea(
  levels: Level[],
  reference: number,
  fraction: number,
) {
  const best = pointOfControl(levels, reference);
  if (!best) return null;
  const v = levels.map(total);
  const target = fraction * sum(v);
  let lo = levels.indexOf(best);
  let hi = lo;
  let mass = v[lo];
  while (mass < target - 1e-12) {
    const down = lo > 0 ? v[lo - 1] : -1;
    const up = hi < v.length - 1 ? v[hi + 1] : -1;
    if (down < 0 && up < 0) break;
    if (up >= down) mass += v[++hi];
    else mass += v[--lo];
  }
  return { low: levels[lo].price, high: levels[hi].price, mass };
}

const area = spatial(
  "value-area",
  "Value area width",
  [
    param(
      "phi",
      "φ",
      "Volume fraction",
      0.7,
      0.1,
      1,
      0.05,
      "none",
      "Share of profile volume the area must contain.",
    ),
  ],
  (profile, p) => {
    const a = valueArea(ladder(profile), profile.close, p.phi);
    return {
      value: a ? a.high - a.low : null,
      vars: {
        "value area low": a?.low ?? null,
        "value area high": a?.high ?? null,
        "volume inside": a?.mass ?? null,
      },
    };
  },
  9,
);

const kappa = (value: number, meaning: string) =>
  param(
    "kappa",
    "κ",
    "Multiple of the mean",
    value,
    0,
    5,
    0.05,
    "none",
    meaning,
  );

function nodes(slug: string, title: string, high: boolean, value: number) {
  return spatial(
    slug,
    title,
    [
      kappa(
        high ? 1.5 : 0.5,
        "Threshold as a multiple of mean volume per ladder level.",
      ),
    ],
    (profile, p) => {
      const levels = ladder(profile);
      const mean = sum(levels.map(total)) / levels.length;
      if (!(mean > 0)) return undefinedOutput();
      const found = levels.filter((l) =>
        high ? total(l) >= p.kappa * mean : total(l) <= p.kappa * mean,
      );
      return {
        value: found.length,
        vars: {
          "mean per level": mean,
          threshold: p.kappa * mean,
          prices: found.map((l) => l.price).join(", ") || "none",
        },
      };
    },
    value,
  );
}

const highNodes = nodes("high-volume-nodes", "High-volume nodes", true, 3);
const lowNodes = nodes("low-volume-nodes", "Low-volume nodes", false, 5);

const concentration = spatial(
  "volume-concentration",
  "Herfindahl concentration of the profile",
  [],
  (profile) => {
    const v = profile.levels.map(total);
    const all = sum(v);
    if (!(all > 0)) return undefinedOutput();
    const h = sum(v.map((x) => (x / all) ** 2));
    return { value: h, vars: { total: all, "effective levels": 1 / h } };
  },
  1604 / 106 ** 2,
);

const centre = spatial(
  "volume-center-of-mass",
  "Volume center of mass of the historical map",
  [],
  (profile) => {
    const all = sum(profile.levels.map(total));
    if (!(all > 0)) return undefinedOutput();
    const com = sum(profile.levels.map((l) => l.price * total(l))) / all;
    return {
      value: com,
      vars: { total: all, "reference minus center": profile.close - com },
    };
  },
  97 + 524 / 106,
);

/** Contiguous runs of levels with volume at least theta. */
export function clusters(levels: Level[], theta: number) {
  const out: { low: number; high: number; mass: number }[] = [];
  let open = false;
  for (const l of levels) {
    const v = total(l);
    if (v >= theta && v > 0) {
      if (open) {
        out[out.length - 1].high = l.price;
        out[out.length - 1].mass += v;
      } else out.push({ low: l.price, high: l.price, mass: v });
      open = true;
    } else open = false;
  }
  return out;
}

const theta = param(
  "theta",
  "θ",
  "Volume threshold",
  10,
  0,
  100,
  1,
  "volume units",
  "A level belongs to a run when its volume reaches this.",
);
const heaviest = <T extends { mass: number }>(xs: T[]) =>
  xs.reduce<T | null>((a, b) => (!a || b.mass > a.mass ? b : a), null);

const clusterDemo = spatial(
  "volume-clusters",
  "Heaviest volume cluster",
  [theta],
  (profile, p) => {
    const found = clusters(ladder(profile), p.theta);
    const top = heaviest(found);
    return {
      value: top?.mass ?? null,
      vars: {
        clusters: found.map((c) => `${c.low}-${c.high}: ${c.mass}`).join("; "),
      },
    };
  },
  46,
);

const shelf = spatial(
  "volume-shelf-strength",
  "Contrast of the heaviest shelf",
  [theta],
  (profile, p) => {
    const levels = ladder(profile);
    const top = heaviest(clusters(levels, p.theta));
    const mean = sum(levels.map(total)) / levels.length;
    if (!top) return undefinedOutput();
    const width = top.high - top.low + 1;
    return {
      value: top.mass / width / mean,
      vars: { mass: top.mass, width, "mean per level": mean },
    };
  },
  46 / 3 / (106 / 12),
);

/** Smallest price whose cumulative volume reaches fraction q of the total. */
export function volumeQuantile(levels: Level[], q: number): number | null {
  const all = sum(levels.map(total));
  if (!(all > 0)) return null;
  let c = 0;
  for (const l of levels) {
    c += total(l);
    if (total(l) > 0 && c >= q * all - 1e-12) return l.price;
  }
  return levels[levels.length - 1].price;
}

const boundaries = spatial(
  "volume-distribution-boundaries",
  "Width between two volume quantiles",
  [
    param(
      "alpha",
      "α",
      "Tail fraction",
      0.1,
      0.01,
      0.49,
      0.01,
      "none",
      "Volume fraction left outside on each side.",
    ),
  ],
  (profile, p) => {
    const levels = ladder(profile);
    const lo = volumeQuantile(levels, p.alpha);
    const hi = volumeQuantile(levels, 1 - p.alpha);
    return {
      value: lo === null || hi === null ? null : hi - lo,
      vars: { lower: lo, upper: hi },
    };
  },
  9,
);

const peaks = spatial(
  "local-activity-peaks",
  "Strict local activity peaks",
  [
    param(
      "radius",
      "r",
      "Comparison radius",
      1,
      1,
      10,
      1,
      "ticks",
      "A peak must exceed every level this close to it.",
      "Fewer, more separated peaks.",
    ),
  ],
  (profile, p) => {
    const v = ladder(profile);
    if (!v.some((l) => total(l) > 0)) return undefinedOutput();
    // Edge levels are excluded: the neighbours beyond them are unobserved.
    const found = v.filter(
      (l, i) =>
        i > 0 &&
        i < v.length - 1 &&
        v
          .slice(Math.max(0, i - p.radius), i + p.radius + 1)
          .every((m) => m === l || total(l) > total(m)),
    );
    return {
      value: found.length,
      vars: { peaks: found.map((l) => l.price).join(", ") || "none" },
    };
  },
  4,
);

const gaps = spatial(
  "activity-gaps",
  "Longest run of quiet levels",
  [{ ...theta, default: 0, meaning: "Levels at or below this are quiet." }],
  (profile, p) => {
    const levels = ladder(profile);
    if (!levels.some((l) => total(l) > p.theta)) return undefinedOutput();
    let run = 0;
    let best = 0;
    let started = false;
    let end: number | null = null;
    // Only interior runs count: a run must be closed by an active level.
    for (const l of levels) {
      if (total(l) <= p.theta) run++;
      else {
        if (started && run > best) [best, end] = [run, l.price - 1];
        [run, started] = [0, true];
      }
    }
    return {
      value: best,
      vars: {
        "longest gap": end === null ? "none" : `${end - best + 1} to ${end}`,
      },
    };
  },
  2,
);

const sensitivity = spatial(
  "profile-sensitivity",
  "Point-of-control bucket under another grid",
  [
    param("w", "w", "Bucket width", 1, 1, 10, 1, "ticks", "Grid width."),
    param("o", "o", "Grid origin", 0, 0, 9, 1, "ticks", "A bucket edge."),
  ],
  (profile, p) => {
    const mass = new Map<number, number>();
    for (const l of profile.levels) {
      const g = bucket(l.price, p.o, p.w);
      mass.set(g, (mass.get(g) ?? 0) + total(l));
    }
    const projected = [...mass].map(([g, v]) => row(p.o + g * p.w, v, 0));
    const best = pointOfControl(
      projected.sort((a, b) => a.price - b.price),
      profile.close,
    );
    return {
      value: best?.price ?? null,
      vars: { "bucket volume": best ? best.buy : null, width: p.w },
    };
  },
  97,
  { w: 3, o: 1 },
);

/** Periods as flat (low, high) pairs; one opportunity per price per period. */
const opportunities: SequenceDemo = {
  id: id("time-price-opportunity"),
  kind: "sequence",
  title: "Time-price opportunity counts",
  inputLabel: "Period ranges as low, high pairs (ticks)",
  params: [],
  compute(input) {
    const count = new Map<number, number>();
    let valid = input.length > 0 && input.length % 2 === 0;
    for (let i = 0; valid && i < input.length; i += 2) {
      const [lo, hi] = [input[i], input[i + 1]];
      valid =
        Number.isInteger(lo) &&
        Number.isInteger(hi) &&
        lo <= hi &&
        hi - lo < 1000;
      for (let p = lo; valid && p <= hi; p++)
        count.set(p, (count.get(p) ?? 0) + 1);
    }
    if (!valid) return undefinedOutput();
    const prices = [...count.keys()].sort((a, b) => a - b);
    const middle = (prices[0] + prices[prices.length - 1]) / 2;
    let best = prices[0];
    for (const p of prices)
      if (
        count.get(p)! > count.get(best)! ||
        (count.get(p) === count.get(best) &&
          Math.abs(p - middle) < Math.abs(best - middle))
      )
        best = p;
    return {
      value: best,
      vars: {
        "opportunities at that price": count.get(best)!,
        counts: prices.map((p) => `${p}: ${count.get(p)}`).join(", "),
      },
    };
  },
  example: { input: [99, 101, 100, 102, 101, 104], params: {}, value: 101 },
};

export const demos: Demo[] = [
  executionMemory,
  memoryPolicies,
  cumulativeProfile,
  exponentialProfile,
  rollingProfile,
  referencePrice,
  absorbedSelling,
  absorbedBuying,
  buyingSupport,
  sellingResistance,
  originalMasses,
  interpretation,
  positioning,
  poc,
  area,
  highNodes,
  lowNodes,
  concentration,
  centre,
  clusterDemo,
  shelf,
  boundaries,
  peaks,
  gaps,
  sensitivity,
  opportunities,
];
