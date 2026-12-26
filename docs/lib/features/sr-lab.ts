// Logic of the Spatial Support and Resistance Laboratory: invented scenarios
// and a causal replay. Website demonstration code, not the proposed engine.
// Every quantity at second T is computed from events stamped at or before T.
import type { Level, MarketEvent } from "../sampling/types";
import {
  addTrade,
  advance,
  bucket,
  createMemory,
  rows,
  type SpatialMemory,
} from "./spatial-memory";
import { runs, trackZones, zonesOf, type Tracked } from "./sr-zones";

export const END = 300;
/** Seconds per candle, heatmap column and zone checkpoint. */
export const STEP = 5;

// ---------------------------------------------------------------------------
// Scenarios. One book per second. Between two books, in order: a top-up of a
// touch too small for the coming executions, the executions themselves (half a
// second before the book), then the other size changes. Executions consume
// displayed size, so at every price covered by both books
//   next = previous - executed + replenished - withdrawn.

type Burst = {
  from: number;
  to: number;
  side: 1 | -1 | 2;
  qty: number;
  /** Only while the best bid lies in [lo, hi]. */
  lo?: number;
  hi?: number;
};
type Wall = {
  side: "bid" | "ask";
  price: number;
  size: number;
  from?: number;
  to?: number;
};
type Thin = { price: number; factor: number; from: number };
type Script = {
  name: string;
  shows: string;
  /** [second, best bid] keyframes, linear in between. */
  path: [number, number][];
  bursts?: Burst[];
  walls?: Wall[];
  thin?: Thin[];
};

/** Shared last 150 seconds of the two histories of scenario E. */
const tail: [number, number][] = [
  [150, 101],
  [200, 100],
  [230, 102],
  [300, 101],
];

export const scripts = {
  A: {
    name: "A. Persistent buying region",
    shows: "Aggressive buying repeats each time the price returns to 99.",
    path: [
      [0, 101],
      [30, 101],
      [45, 98],
      [55, 98],
      [80, 103],
      [110, 98],
      [125, 98],
      [150, 103],
      [185, 98],
      [200, 98],
      [235, 104],
      [300, 103],
    ],
    bursts: [{ from: 0, to: 210, side: 1, qty: 12, hi: 98 }],
  },
  B: {
    name: "B. Passive absorption",
    shows: "Heavy selling meets a bid at 97 that stays displayed.",
    path: [
      [0, 103],
      [60, 97],
      [200, 97],
      [240, 101],
      [300, 102],
    ],
    bursts: [{ from: 55, to: 200, side: -1, qty: 10, hi: 97 }],
    walls: [{ side: "bid", price: 97, size: 60 }],
  },
  C: {
    name: "C. Liquidity withdrawal",
    shows: "A large bid at 96 is removed shortly before the price arrives.",
    path: [
      [0, 103],
      [90, 101],
      [140, 98],
      [165, 96],
      [230, 90],
      [300, 91],
    ],
    bursts: [{ from: 100, to: 230, side: -1, qty: 5 }],
    walls: [{ side: "bid", price: 96, size: 80, to: 140 }],
  },
  D: {
    name: "D. History without current liquidity",
    shows: "Much volume traded near 98; little is displayed there later.",
    path: [
      [0, 97],
      [40, 98],
      [80, 97],
      [130, 98],
      [180, 105],
      [260, 105],
      [300, 101],
    ],
    bursts: [{ from: 0, to: 130, side: 2, qty: 10 }],
    thin: [96, 97, 98, 99].map((price) => ({ price, factor: 0.15, from: 160 })),
  },
  E1: {
    name: "E1. Same final book: selling absorbed below",
    shows: "Early heavy selling at 98; from second 150 identical to E2.",
    path: [[0, 101], [40, 98], [110, 98], ...tail],
    bursts: [{ from: 40, to: 110, side: -1, qty: 9, hi: 98 }],
    walls: [{ side: "bid", price: 98, size: 40, to: 110 }],
  },
  E2: {
    name: "E2. Same final book: buying absorbed above",
    shows: "Early heavy buying at 105; from second 150 identical to E1.",
    path: [[0, 101], [40, 104], [110, 104], ...tail],
    bursts: [{ from: 40, to: 110, side: 1, qty: 9, lo: 104 }],
    walls: [{ side: "ask", price: 105, size: 40, to: 110 }],
  },
  F: {
    name: "F. Multi-scale disagreement",
    shows: "Long activity near 96, then a short burst of activity near 103.",
    path: [
      [0, 97],
      [60, 96],
      [120, 97],
      [200, 96],
      [240, 103],
      [300, 103],
    ],
    bursts: [
      { from: 0, to: 200, side: 2, qty: 6 },
      { from: 240, to: 300, side: 2, qty: 10 },
    ],
  },
  G: {
    name: "G. Breakout and retest",
    shows: "Buying fails twice at 105, breaks through, then returns to it.",
    path: [
      [0, 99],
      [40, 104],
      [55, 104],
      [75, 100],
      [105, 104],
      [120, 104],
      [140, 100],
      [170, 104],
      [190, 104],
      [210, 109],
      [230, 110],
      [260, 105],
      [275, 105],
      [300, 109],
    ],
    bursts: [
      { from: 0, to: 195, side: 1, qty: 12, lo: 104 },
      { from: 195, to: 215, side: 1, qty: 9 },
      { from: 250, to: 280, side: -1, qty: 6, hi: 106 },
    ],
    walls: [
      { side: "ask", price: 105, size: 50, to: 196 },
      { side: "bid", price: 105, size: 30, from: 210 },
    ],
  },
  H: {
    name: "H. Structural exhaustion",
    shows: "Four visits to 96: the bid shrinks and penetration deepens.",
    path: [
      [0, 102],
      [30, 96],
      [45, 96],
      [65, 101],
      [90, 96],
      [105, 96],
      [125, 101],
      [150, 96],
      [162, 95],
      [185, 100],
      [210, 96],
      [225, 94],
      [250, 91],
      [300, 90],
    ],
    bursts: [{ from: 0, to: 250, side: -1, qty: 10, hi: 96 }],
    walls: [
      { side: "bid", price: 96, size: 70, to: 65 },
      { side: "bid", price: 96, size: 45, from: 65, to: 125 },
      { side: "bid", price: 96, size: 22, from: 125, to: 185 },
      { side: "bid", price: 96, size: 6, from: 185 },
    ],
  },
} satisfies Record<string, Script>;

export type ScenarioId = keyof typeof scripts;
export const scenarioIds = Object.keys(scripts) as ScenarioId[];

/** Deterministic small integer from two integers. */
const noise = (a: number, b: number, n: number) =>
  ((a * 73 + b * 37 + a * a * 11) % 101) % n;

const bidAt = (path: [number, number][], t: number) => {
  const k = path.findIndex(([at]) => at >= t);
  if (k <= 0) return path[0][1];
  const [a, x] = path[k - 1];
  const [b, y] = path[k];
  return Math.round(x + ((y - x) * (t - a)) / (b - a));
};

const BASE = [8, 10, 12, 11, 10, 9, 8, 8];

export type BookSide = "bid" | "ask";

/** A change of displayed size that is not an execution. */
export type LiquidityEvent = {
  kind: "liquidity";
  t: number;
  side: BookSide;
  price: number;
  qty: number;
  action: "replenish" | "withdraw";
};
export type LabEvent = MarketEvent | LiquidityEvent;

export function scenarioEvents(id: ScenarioId): LabEvent[] {
  const script: Script = scripts[id];
  const events: LabEvent[] = [];
  let previous: BookEvent | null = null;
  const active = (x: { from?: number; to?: number }, t: number) =>
    t >= (x.from ?? 0) && t < (x.to ?? Infinity);
  for (let t = 0; t <= END; t++) {
    const bid = bidAt(script.path, t);
    const trades: Trade[] = [];
    if (t > 0) {
      // Trades execute against the book published one second earlier.
      const touch = bidAt(script.path, t - 1);
      const at = t * 1000 - 500;
      const trade = (side: 1 | -1, qty: number) =>
        trades.push({
          kind: "trade",
          t: at,
          price: side === 1 ? touch + 1 : touch,
          qty,
          side,
        });
      if (t % 2) trade(1, 1 + noise(t, 1, 3));
      else trade(-1, 1 + noise(t, 2, 3));
      for (const b of script.bursts ?? []) {
        if (t < b.from || t > b.to) continue;
        if (touch < (b.lo ?? -Infinity) || touch > (b.hi ?? Infinity)) continue;
        const side = b.side === 2 ? (noise(t, 3, 2) ? 1 : -1) : b.side;
        trade(side, b.qty);
      }
    }
    const consumed = (side: BookSide, price: number) =>
      trades.reduce(
        (a, e) =>
          e.price === price && (e.side === 1 ? "ask" : "bid") === side
            ? a + e.qty
            : a,
        0,
      );
    /** Size the script wants before this second's executions. */
    const target = (price: number, k: number, side: BookSide) => {
      let size = BASE[k] + noise(price, Math.floor(t / 7), 3);
      for (const x of script.thin ?? [])
        if (x.price === price && t >= x.from)
          size = Math.max(1, Math.round(size * x.factor));
      for (const w of script.walls ?? [])
        if (w.side === side && w.price === price && active(w, t))
          size += w.size;
      return size;
    };
    // A published level keeps at least one unit, so the scripted path holds.
    const level = (price: number, k: number, side: BookSide): Level => [
      price,
      Math.max(1, target(price, k, side) - consumed(side, price)),
    ];
    const book: BookEvent = {
      kind: "book",
      t: t * 1000,
      bids: BASE.map((_, k) => level(bid - k, k, "bid")),
      asks: BASE.map((_, k) => level(bid + 1 + k, k, "ask")),
    };
    const early: LiquidityEvent[] = [];
    const late: LiquidityEvent[] = [];
    if (previous) {
      const change = (
        list: LiquidityEvent[],
        at: number,
        side: BookSide,
        price: number,
        delta: number,
      ) => {
        if (delta)
          list.push({
            kind: "liquidity",
            t: at,
            side,
            price,
            qty: Math.abs(delta),
            action: delta > 0 ? "replenish" : "withdraw",
          });
      };
      for (const side of ["bid", "ask"] as const) {
        const before = side === "bid" ? previous.bids : previous.asks;
        const after = side === "bid" ? book.bids : book.asks;
        const prices = new Set([...before, ...after].map((l) => l[0]));
        for (const price of prices) {
          // Outside either book the size is unknown: no change is claimed.
          const old = covered(before, price, side);
          const next = covered(after, price, side);
          if (old === null || next === null) continue;
          const q = consumed(side, price);
          const top = q ? Math.max(0, q + 1 - old) : 0;
          change(early, t * 1000 - 750, side, price, top);
          change(late, t * 1000 - 250, side, price, next - (old + top - q));
        }
      }
    }
    events.push(...early, ...trades, ...late, book);
    previous = book;
  }
  return events;
}

// ---------------------------------------------------------------------------
// Configuration.

export const definitions = {
  original: "Original footprint (sells below, buys above)",
  directional: "Directional (buys below, sells above)",
  volume: "Total executed volume",
  absorbed: "Absorbed aggressive volume",
  displayed: "Displayed depth now",
  historical: "Time-weighted displayed depth",
} as const;
export type Definition = keyof typeof definitions;

export const references = {
  mid: "Mid-price",
  last: "Last trade",
  close: "Last completed 5 s close",
  vwap: "Decayed execution VWAP",
} as const;
export type Reference = keyof typeof references;

export const weightings = {
  uniform: "Uniform",
  exponential: "Exponential",
  gaussian: "Gaussian",
  inverse: "Inverse distance",
  window: "Finite window",
} as const;
export type Weighting = keyof typeof weightings;

export const normalizations = {
  raw: "Weighted sum (quantity)",
  mean: "Weighted mean per bucket",
  share: "Share: side / (support + resistance)",
} as const;
export type Normalization = keyof typeof normalizations;

export type Config = {
  /** Seconds; null keeps everything. */
  halfLife: number | null;
  /** Rolling window in seconds; 0 keeps the whole history. */
  window: number;
  /** Bucket width in ticks. */
  width: number;
  reference: Reference;
  weighting: Weighting;
  /** Distance scale of the weighting, ticks. */
  scale: number;
  support: Definition;
  resistance: Definition;
  /** Zone cut as a fraction of the side maximum. */
  theta: number;
  /** Zones kept per side. */
  zones: number;
  normalization: Normalization;
};

export const defaults: Config = {
  halfLife: 120,
  window: 0,
  width: 1,
  reference: "mid",
  weighting: "exponential",
  scale: 5,
  support: "original",
  resistance: "original",
  theta: 0.5,
  zones: 3,
  normalization: "raw",
};

export function weight(kind: Weighting, d: number, scale: number): number {
  const x = Math.abs(d);
  if (kind === "uniform") return 1;
  if (kind === "exponential") return Math.exp(-x / scale);
  if (kind === "gaussian") return Math.exp(-(x * x) / (2 * scale * scale));
  if (kind === "inverse") return 1 / (1 + x / scale);
  return x <= scale ? 1 : 0;
}

// ---------------------------------------------------------------------------
// Replay.

type Trade = Extract<MarketEvent, { kind: "trade" }>;
type BookEvent = Extract<MarketEvent, { kind: "book" }>;
type Absorbed = { t: number; price: number; qty: number; side: 1 | -1 };

export type Row = {
  /** Lowest tick of the bucket, and its middle. */
  price: number;
  mid: number;
  buy: number;
  sell: number;
  unknown: number;
  absorbedBuy: number;
  absorbedSell: number;
  /** Null when some tick of the bucket is outside the published book. */
  bid: number | null;
  ask: number | null;
  /** Time-weighted displayed size over observed time; null if never observed. */
  histBid: number | null;
  histAsk: number | null;
};

const seconds = (e: MarketEvent) => e.t / 1000;
const midOf = (b: BookEvent) => (b.bids[0][0] + b.asks[0][0]) / 2;

/**
 * Response gate: q * exp(-adverse move / 1 tick), knowable only at the first
 * book after the execution.
 */
export function absorbedPrints(events: LabEvent[]): Absorbed[] {
  const out: Absorbed[] = [];
  let previous: BookEvent | null = null;
  let pending: Trade[] = [];
  for (const e of events) {
    if (e.kind === "trade") pending.push(e);
    if (e.kind === "gap") [previous, pending] = [null, []];
    if (e.kind !== "book") continue;
    if (previous)
      for (const t of pending) {
        if (!t.side) continue;
        const move = t.side * (midOf(e) - midOf(previous));
        out.push({
          t: seconds(e),
          price: t.price,
          qty: t.qty * Math.exp(-Math.max(0, move)),
          side: t.side,
        });
      }
    [previous, pending] = [e, []];
  }
  return out;
}

/** Decayed time-average of displayed size per tick and side. */
function history(
  books: BookEvent[],
  from: number,
  to: number,
  halfLife: number | null,
) {
  const out = {
    bid: new Map<number, { m: number; z: number }>(),
    ask: new Map<number, { m: number; z: number }>(),
  };
  books.forEach((book, i) => {
    // The book is in force until the next one, and is clipped to the window.
    const start = Math.max(from, seconds(book));
    const stop = Math.min(
      to,
      i + 1 < books.length ? seconds(books[i + 1]) : to,
    );
    if (stop <= start) return;
    const share =
      halfLife === null
        ? stop - start
        : 2 ** (-(to - stop) / halfLife) - 2 ** (-(to - start) / halfLife);
    for (const side of ["bid", "ask"] as const)
      for (const [price, size] of side === "bid" ? book.bids : book.asks) {
        const cell = out[side].get(price) ?? { m: 0, z: 0 };
        cell.m += share * size;
        cell.z += share;
        out[side].set(price, cell);
      }
  });
  return out;
}

const covered = (levels: Level[], price: number, side: "bid" | "ask") => {
  const found = levels.find(([p]) => p === price);
  if (found) return found[1];
  const last = levels[levels.length - 1][0];
  return (side === "bid" ? price < last : price > last) ? null : 0;
};

export type Past = {
  trades: Trade[];
  books: BookEvent[];
  absorbed: Absorbed[];
};

/** Price rows at second T from the given past only. */
export function rowsAt(
  past: Past,
  t: number,
  config: Config,
  memories?: { trades: SpatialMemory; absorbed: SpatialMemory },
): Row[] {
  const from = config.window > 0 ? Math.max(0, t - config.window) : 0;
  const build = (list: Past["absorbed"] | Trade[]) => {
    let memory = createMemory(config.halfLife);
    for (const e of list) {
      const at = "kind" in e ? e.t / 1000 : e.t;
      if (at > t || (config.window > 0 && at <= t - config.window)) continue;
      memory = addTrade(memory, {
        at,
        price: e.price,
        qty: e.qty,
        side: e.side,
      });
    }
    return memory;
  };
  const executed = rows(memories?.trades ?? build(past.trades), t);
  const absorbed = rows(memories?.absorbed ?? build(past.absorbed), t);
  const books = past.books.filter((b) => seconds(b) <= t);
  const current = books.at(-1);
  if (!current) return [];
  const depth = history(books, from, t, config.halfLife);
  const ticks = [
    ...executed.map((r) => r.price),
    ...current.bids.map((l) => l[0]),
    ...current.asks.map((l) => l[0]),
    ...depth.bid.keys(),
    ...depth.ask.keys(),
  ];
  const w = config.width;
  const first = bucket(Math.min(...ticks), 0, w);
  const last = bucket(Math.max(...ticks), 0, w);
  return Array.from({ length: last - first + 1 }, (_, k) => {
    const price = (first + k) * w;
    const inside = Array.from({ length: w }, (_, i) => price + i);
    const add = <T>(xs: T[], f: (x: T) => number) =>
      xs.reduce((a, x) => a + f(x), 0);
    const e = executed.filter((r) => bucket(r.price, 0, w) === first + k);
    const a = absorbed.filter((r) => bucket(r.price, 0, w) === first + k);
    const now = (side: "bid" | "ask") => {
      const levels = side === "bid" ? current.bids : current.asks;
      const sizes = inside.map((p) => covered(levels, p, side));
      return sizes.includes(null) ? null : add(sizes as number[], (x) => x);
    };
    const hist = (side: "bid" | "ask") => {
      const cells = inside.flatMap((p) => depth[side].get(p) ?? []);
      return cells.length ? add(cells, (c) => c.m / c.z) : null;
    };
    return {
      price,
      mid: price + (w - 1) / 2,
      buy: add(e, (r) => r.b),
      sell: add(e, (r) => r.s),
      unknown: add(e, (r) => r.u),
      absorbedBuy: add(a, (r) => r.b),
      absorbedSell: add(a, (r) => r.s),
      bid: now("bid"),
      ask: now("ask"),
      histBid: hist("bid"),
      histAsk: hist("ask"),
    };
  });
}

/** The per-price field of one side's definition; null where unknown. */
export function field(
  row: Row,
  side: "support" | "resistance",
  definition: Definition,
): number | null {
  const s = side === "support";
  switch (definition) {
    case "original":
      return s ? row.sell : row.buy;
    case "directional":
      return s ? row.buy : row.sell;
    case "volume":
      return row.buy + row.sell + row.unknown;
    case "absorbed":
      return s ? row.absorbedSell : row.absorbedBuy;
    case "displayed":
      return s ? row.bid : row.ask;
    case "historical":
      return s ? row.histBid : row.histAsk;
  }
}

/** Definitions whose values are quantities of one kind and may be compared. */
export const unit = (d: Definition) =>
  d === "displayed" || d === "historical" ? "displayed" : "executed";

export type Zone = Tracked & {
  side: "support" | "resistance";
  /** Separate visits of the mid since this identity was first emitted. */
  visits: number;
};

export function score(data: Row[], ref: number, config: Config) {
  const one = (side: "support" | "resistance") => {
    let sum = 0;
    let weights = 0;
    for (const row of data) {
      if (side === "support" ? row.mid >= ref : row.mid <= ref) continue;
      const value = field(row, side, config[side]);
      if (value === null) continue;
      const w = weight(config.weighting, row.mid - ref, config.scale);
      sum += w * value;
      weights += w;
    }
    return { sum, weights };
  };
  const s = one("support");
  const r = one("resistance");
  if (config.normalization === "raw")
    return { support: s.sum, resistance: r.sum };
  if (config.normalization === "mean")
    return {
      support: s.weights > 0 ? s.sum / s.weights : null,
      resistance: r.weights > 0 ? r.sum / r.weights : null,
    };
  const both = s.sum + r.sum;
  if (unit(config.support) !== unit(config.resistance) || !(both > 0))
    return { support: null, resistance: null };
  return { support: s.sum / both, resistance: r.sum / both };
}

/** Contiguous buckets above theta times the side maximum, strongest first. */
export function sideZones(
  data: Row[],
  ref: number,
  side: "support" | "resistance",
  config: Config,
) {
  const values = data.map((row) =>
    (side === "support" ? row.mid < ref : row.mid > ref)
      ? (field(row, side, config[side]) ?? 0)
      : 0,
  );
  const max = Math.max(0, ...values);
  const labels = runs(values.map((v) => max > 0 && v >= config.theta * max));
  const w = config.width;
  return zonesOf(values, labels)
    .sort((a, b) => b.mass - a.mass)
    .slice(0, config.zones)
    .map((z) => {
      const lower = data[z.lower].price;
      const upper = data[z.upper].price + w - 1;
      return {
        ...z,
        lower,
        upper,
        center: (lower + upper) / 2,
        weighted: z.weighted === null ? null : data[0].mid + z.weighted * w,
        width: upper - lower + 1,
        peakPrice: data[z.peakPrice].price,
      };
    })
    .sort((a, b) => a.lower - b.lower);
}

function referenceAt(past: Past, t: number, config: Config): number | null {
  const books = past.books.filter((b) => seconds(b) <= t);
  const trades = past.trades.filter((e) => seconds(e) <= t);
  if (!books.length) return null;
  const mid = midOf(books[books.length - 1]);
  if (config.reference === "mid") return mid;
  if (config.reference === "last") return trades.at(-1)?.price ?? null;
  if (config.reference === "close") {
    const boundary = Math.floor(t / STEP) * STEP;
    return trades.filter((e) => seconds(e) <= boundary).at(-1)?.price ?? null;
  }
  let mass = 0;
  let moment = 0;
  for (const e of trades) {
    const age = t - seconds(e);
    if (config.window > 0 && age >= config.window) continue;
    const q =
      e.qty * (config.halfLife === null ? 1 : 2 ** (-age / config.halfLife));
    mass += q;
    moment += q * e.price;
  }
  return mass > 0 ? moment / mass : null;
}

/** Seconds of the trailing liquidity ledger. */
export const LEDGER = 30;

export type Flow = { executed: number; replenished: number; withdrawn: number };
export type Flows = Record<BookSide, Map<number, Flow>>;

/** Executed, replenished and withdrawn size per tick over (from, to]. */
export function flowsOver(events: LabEvent[], from: number, to: number): Flows {
  const out: Flows = { bid: new Map(), ask: new Map() };
  for (const e of events) {
    if (e.kind !== "trade" && e.kind !== "liquidity") continue;
    if (e.t <= from * 1000 || e.t > to * 1000) continue;
    if (e.kind === "trade" && !e.side) continue;
    const side = e.kind === "liquidity" ? e.side : e.side === 1 ? "ask" : "bid";
    let f = out[side].get(e.price);
    if (!f)
      out[side].set(
        e.price,
        (f = { executed: 0, replenished: 0, withdrawn: 0 }),
      );
    if (e.kind === "trade") f.executed += e.qty;
    else f[e.action === "replenish" ? "replenished" : "withdrawn"] += e.qty;
  }
  return out;
}

export type Candle = {
  from: number;
  open: number;
  high: number;
  low: number;
  close: number;
  complete: boolean;
};

export type Frame = {
  t: number;
  mids: number[];
  candles: Candle[];
  trades: Trade[];
  rows: Row[];
  reference: number | null;
  zones: Zone[];
  /** Liquidity ledger over the last LEDGER seconds. */
  flows: Flows;
  outputs: {
    t: number;
    support: number | null;
    resistance: number | null;
    reference: number | null;
  }[];
  /** Per 5 s column: time-mean displayed size and absorbed volume by tick. */
  heat: {
    bid: Map<number, number>;
    ask: Map<number, number>;
    absorbed: Map<number, number>;
  }[];
};

/**
 * The state at second t. Passing the full event list is equivalent to passing
 * its prefix: everything later than t is discarded first.
 */
export function replay(events: LabEvent[], t: number, config: Config): Frame {
  const seen = events.filter((e) => e.t <= t * 1000);
  const past: Past = {
    trades: seen.filter((e): e is Trade => e.kind === "trade"),
    books: seen.filter((e): e is BookEvent => e.kind === "book"),
    absorbed: absorbedPrints(seen),
  };
  const mids = past.books.map(midOf);

  const candles: Candle[] = [];
  for (let from = 0; from < t; from += STEP) {
    const prices = past.trades
      .filter((e) => seconds(e) > from && seconds(e) <= from + STEP)
      .map((e) => e.price);
    if (prices.length)
      candles.push({
        from,
        open: prices[0],
        high: Math.max(...prices),
        low: Math.min(...prices),
        close: prices[prices.length - 1],
        complete: from + STEP <= t,
      });
  }

  // Zone identities are assigned at successive 5 s boundaries, then at t.
  const times: number[] = [];
  for (let at = STEP; at < t; at += STEP) times.push(at);
  times.push(t);

  let memory = {
    trades: createMemory(config.halfLife),
    absorbed: createMemory(config.halfLife),
  };
  let ti = 0;
  let ai = 0;
  const tracked = { support: [] as Tracked[], resistance: [] as Tracked[] };
  let nextId = 1;
  const visits = new Map<number, { count: number; inside: boolean }>();
  const outputs: Frame["outputs"] = [];
  let data: Row[] = [];
  let zones: Zone[] = [];
  let previousAt = 0;
  for (const at of times) {
    // Incremental memory; a rolling window is rebuilt from the past instead.
    if (!config.window) {
      for (; ti < past.trades.length && seconds(past.trades[ti]) <= at; ti++) {
        const e = past.trades[ti];
        memory.trades = addTrade(memory.trades, {
          at: seconds(e),
          price: e.price,
          qty: e.qty,
          side: e.side,
        });
      }
      for (; ai < past.absorbed.length && past.absorbed[ai].t <= at; ai++) {
        const a = past.absorbed[ai];
        memory.absorbed = addTrade(memory.absorbed, { ...a, at: a.t });
      }
      memory = {
        trades: advance(memory.trades, at),
        absorbed: advance(memory.absorbed, at),
      };
    }
    data = rowsAt(past, at, config, config.window ? undefined : memory);
    const ref = referenceAt(past, at, config);
    const value =
      ref === null
        ? { support: null, resistance: null }
        : score(data, ref, config);
    outputs.push({ t: at, ...value, reference: ref });
    zones = [];
    for (const side of ["support", "resistance"] as const) {
      const found = ref === null ? [] : sideZones(data, ref, side, config);
      const r = trackZones(tracked[side], found, at, nextId);
      nextId = r.nextId;
      tracked[side] = r.zones;
      for (const z of r.zones) {
        let v = visits.get(z.id);
        if (!v) visits.set(z.id, (v = { count: 0, inside: false }));
        else
          for (let s = previousAt + 1; s <= at; s++) {
            const inside = mids[s] >= z.lower && mids[s] <= z.upper;
            if (inside && !v.inside) v.count++;
            v.inside = inside;
          }
        zones.push({ ...z, side, visits: v.count });
      }
    }
    previousAt = at;
  }

  const heat: Frame["heat"] = [];
  for (let from = 0; from < t; from += STEP) {
    const to = Math.min(t, from + STEP);
    const h = history(
      past.books.filter((b) => seconds(b) >= from - 1),
      from,
      to,
      null,
    );
    const mean = (m: Map<number, { m: number; z: number }>) =>
      new Map([...m].map(([p, c]) => [p, c.m / c.z]));
    const absorbed = new Map<number, number>();
    for (const a of past.absorbed)
      if (a.t > from && a.t <= to)
        absorbed.set(a.price, (absorbed.get(a.price) ?? 0) + a.qty);
    heat.push({ bid: mean(h.bid), ask: mean(h.ask), absorbed });
  }

  return {
    t,
    mids,
    candles,
    trades: past.trades,
    rows: data,
    reference: outputs.at(-1)?.reference ?? null,
    zones,
    flows: flowsOver(seen, t - LEDGER, t),
    outputs,
    heat,
  };
}
