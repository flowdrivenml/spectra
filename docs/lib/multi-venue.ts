// Website demonstrations of the proposed multi-venue sampling constructions.
// Illustrative code, not a Spectra engine. Every rule is causal: it sees one
// event at a time, in processing order.
import {
  disagreement,
  externalClockExample,
  median as medianOf,
  venueNames,
} from "./features/multistream";

export { disagreement };
export type Side = 1 | -1;
export type MvEvent =
  | {
      t: number;
      venue: string;
      kind: "trade";
      price: number;
      qty: number;
      side: Side;
    }
  | {
      t: number;
      venue: string;
      kind: "quote";
      bid: number;
      ask: number;
      /** Displayed quantity inside the configured band, per side. */
      bidQty: number;
      askQty: number;
    }
  | { t: number; venue: string; kind: "gap" }
  /** Time passing only. It belongs to no venue and to no bar. */
  | { t: number; venue: ""; kind: "timer" };

export type Quote = Omit<Extract<MvEvent, { kind: "quote" }>, "kind" | "venue">;
export type Params = Record<string, number>;

export type View = {
  t: number;
  venues: string[];
  /** Venues whose inputs for this rule are present and fresh. */
  eligible: string[];
  quotes: Record<string, Quote | undefined>;
  mid: (venue: string) => number;
};

export type Decision = {
  value: number | null;
  threshold: number;
  /** Present when the bar closes with this event. */
  close?: string;
  detail?: Record<string, number | string>;
};

export type Param = {
  key: string;
  label: string;
  min: number;
  max: number;
  step: number;
  default: number;
  unit: string;
  meaning: string;
};

export type Rule = {
  id: string;
  name: string;
  /** Rules on quotes apply the freshness limit; trade rules only gaps. */
  needs: "quotes" | "trades";
  statistic: string;
  params: Param[];
  init: (p: Params, venues: string[]) => any;
  step: (state: any, e: MvEvent, view: View, p: Params) => Decision;
  /** Clear bar-local state after a closure. */
  reset: (state: any, p: Params) => void;
  /** Drop state that may not cross a gap of one venue. */
  invalidate: (state: any, venue: string, p: Params) => void;
  example: {
    venues: string[];
    params: Params;
    events: MvEvent[];
    /** Indices of the events that close a bar, computed by hand. */
    closes: number[];
  };
};

export type MvBar = {
  id: number;
  firstSeq: number;
  lastSeq: number;
  triggerSeq: number;
  openTime: number;
  closeTime: number;
  availableTime: number;
  reason: string;
  statistic: number | null;
  threshold: number | null;
  /** OHLCV of the configured price venue only. */
  open: number | null;
  high: number | null;
  low: number | null;
  close: number | null;
  volume: number;
  notional: number;
  trades: number;
  eligible: string[];
  missing: string[];
  offsets: Record<string, [number, number]>;
};

export type RunOptions = {
  venues: string[];
  params?: Params;
  priceVenue?: string;
  maxAgeMs?: number;
  maxDurationMs?: number;
};

export const defaults = (rule: Rule): Params =>
  Object.fromEntries(rule.params.map((p) => [p.key, p.default]));

/** Median of a non-empty list. */
export const median = (xs: number[]) => medianOf(xs)!;

export function runRule(rule: Rule, events: MvEvent[], options: RunOptions) {
  const venues = options.venues;
  const priceVenue = options.priceVenue ?? venues[0];
  const maxAge = options.maxAgeMs ?? Infinity;
  const p = { ...defaults(rule), ...options.params };
  for (const spec of rule.params) {
    const v = p[spec.key];
    if (!Number.isFinite(v) || v < spec.min || v > spec.max)
      throw Error(`${rule.id}: invalid ${spec.key} = ${v}`);
  }
  const state = rule.init(p, venues);
  const quotes: Record<string, Quote | undefined> = {};
  const down = new Set<string>();
  const bars: MvBar[] = [];
  let open: MvBar | null = null;
  let last: Decision = { value: null, threshold: 0 };
  let discarded = 0;

  const view = (t: number): View => ({
    t,
    venues,
    eligible: venues.filter((v) => {
      if (down.has(v)) return false;
      if (rule.needs === "trades") return true;
      const q = quotes[v];
      return q !== undefined && t - q.t <= maxAge;
    }),
    quotes,
    mid: (v) => (quotes[v]!.bid + quotes[v]!.ask) / 2,
  });

  const emit = (seq: number, t: number, reason: string, v: View) => {
    bars.push({
      ...open!,
      id: bars.length,
      triggerSeq: seq,
      availableTime: t,
      reason,
      statistic: last.value,
      threshold: last.threshold,
      eligible: v.eligible,
      missing: venues.filter((x) => !v.eligible.includes(x)),
    });
    open = null;
    rule.reset(state, p);
  };

  const steps = events.map((e, seq) => {
    if (e.kind === "gap") {
      if (open) discarded += 1;
      open = null;
      down.add(e.venue);
      delete quotes[e.venue];
      rule.invalidate(state, e.venue, p);
      return { seq, value: null, threshold: last.threshold } as Decision & {
        seq: number;
      };
    }
    let closed = false;
    // A maximum duration is revealed by this event, which is excluded.
    if (
      open &&
      options.maxDurationMs !== undefined &&
      e.t - open.openTime >= options.maxDurationMs
    ) {
      emit(seq, e.t, "maximum duration", view(e.t));
      closed = true;
    }
    if (e.kind !== "timer") {
      down.delete(e.venue);
      if (e.kind === "quote") {
        const { kind, venue, ...q } = e;
        quotes[venue] = q;
      }
      open ??= {
        id: 0,
        firstSeq: seq,
        lastSeq: seq,
        triggerSeq: seq,
        openTime: e.t,
        closeTime: e.t,
        availableTime: e.t,
        reason: "",
        statistic: null,
        threshold: null,
        open: null,
        high: null,
        low: null,
        close: null,
        volume: 0,
        notional: 0,
        trades: 0,
        eligible: [],
        missing: [],
        offsets: {},
      };
      open.lastSeq = seq;
      open.closeTime = e.t;
      (open.offsets[e.venue] ??= [seq, seq])[1] = seq;
      if (e.kind === "trade" && e.venue === priceVenue) {
        open.open ??= e.price;
        open.high = Math.max(open.high ?? e.price, e.price);
        open.low = Math.min(open.low ?? e.price, e.price);
        open.close = e.price;
        open.volume += e.qty;
        open.notional += e.price * e.qty;
        open.trades += 1;
      }
    }
    const v = view(e.t);
    last = rule.step(state, e, v, p);
    if (last.close && open) {
      emit(seq, e.t, last.close, v);
      closed = true;
    }
    return { ...last, seq, close: closed ? (last.close ?? "max") : undefined };
  });
  return { steps, bars, discarded };
}

/* ----------------------------------------------------------------------------
 * Shared windows and measures
 * ------------------------------------------------------------------------- */

type Flow = { t: number; venue: string; signed: number; price: number };

/** Trades received in (t - windowMs, t]. */
function roll(window: Flow[], e: MvEvent, windowMs: number) {
  if (e.kind === "trade")
    window.push({
      t: e.t,
      venue: e.venue,
      signed: e.side * e.price * e.qty,
      price: e.price,
    });
  while (window.length && window[0].t <= e.t - windowMs) window.shift();
}

const dropVenue = (window: Flow[], venue: string) => {
  for (let i = window.length - 1; i >= 0; i--)
    if (window[i].venue === venue) window.splice(i, 1);
};

const sums = (venues: string[], window: Flow[]) =>
  venues.map((v) =>
    window.reduce((a, f) => (f.venue === v ? a + f.signed : a), 0),
  );

/** Mean pairwise histogram intersection of normalised profiles. */
export function overlap(profiles: Map<number, number>[]) {
  const norm = profiles.map((h) => {
    const total = [...h.values()].reduce((a, b) => a + b, 0);
    return new Map([...h].map(([k, v]) => [k, v / total]));
  });
  let sum = 0;
  let pairs = 0;
  for (let i = 0; i < norm.length; i++)
    for (let j = i + 1; j < norm.length; j++) {
      for (const [bin, share] of norm[i])
        sum += Math.min(share, norm[j].get(bin) ?? 0);
      pairs += 1;
    }
  return pairs ? sum / pairs : null;
}

export function divergenceBps(
  mids: Record<string, number>,
  reference: "median" | "anchor" | "leave-one-out",
  anchor: string,
) {
  const names = Object.keys(mids);
  if (names.length < 2 || (reference === "anchor" && !(anchor in mids)))
    return null;
  return Math.max(
    ...names.map((v) => {
      const ref =
        reference === "anchor"
          ? mids[anchor]
          : median(
              names
                .filter((u) => reference === "median" || u !== v)
                .map((u) => mids[u]),
            );
      return 1e4 * Math.abs(mids[v] / ref - 1);
    }),
  );
}

/* ----------------------------------------------------------------------------
 * Example input helpers
 * ------------------------------------------------------------------------- */

export const trade = (
  t: number,
  venue: string,
  price: number,
  qty: number,
  side: Side,
): MvEvent => ({ t, venue, kind: "trade", price, qty, side });

export const quote = (
  t: number,
  venue: string,
  mid: number,
  bidQty = 10,
  askQty = 10,
): MvEvent => ({
  t,
  venue,
  kind: "quote",
  bid: mid - 0.5,
  ask: mid + 0.5,
  bidQty,
  askQty,
});

const gapless = () => {};
const param = (
  key: string,
  label: string,
  value: number,
  min: number,
  max: number,
  step: number,
  unit: string,
  meaning: string,
): Param => ({ key, label, default: value, min, max, step, unit, meaning });

const windowParam = (value = 1000) =>
  param(
    "windowMs",
    "Rolling window W",
    value,
    100,
    60000,
    100,
    "ms",
    "Trades received within this span are counted.",
  );
const V3 = ["A", "B", "C"];
const quoted = (mid = 1000) => V3.map((v, i) => quote(i, v, mid));

/* ----------------------------------------------------------------------------
 * 1. Venue consensus
 * ------------------------------------------------------------------------- */

const consensus: Rule = {
  id: "venue-consensus",
  name: "Venue consensus bars",
  needs: "trades",
  statistic: "Agreeing share c",
  params: [
    param(
      "rho",
      "Trigger share",
      1,
      0.5,
      1,
      0.01,
      "fraction",
      "Share of the group that must agree.",
    ),
    param(
      "rhoLow",
      "Rearm share",
      0.34,
      0,
      0.99,
      0.01,
      "fraction",
      "Agreement must fall to this before the next closure.",
    ),
    param(
      "minFlow",
      "Minimum venue flow",
      500,
      0,
      1e9,
      100,
      "quote",
      "Smaller net flow counts as no direction.",
    ),
    windowParam(),
  ],
  init: () => ({ window: [] as Flow[], armed: false }),
  step(s, e, view, p): Decision {
    roll(s.window, e, p.windowMs);
    const flows = sums(view.eligible, s.window);
    const up = flows.filter((f) => f > 0 && f >= p.minFlow).length;
    const down = flows.filter((f) => f < 0 && -f >= p.minFlow).length;
    const c = Math.max(up, down) / view.venues.length;
    let close: string | undefined;
    if (s.armed && c >= p.rho) {
      close = up >= down ? "buy consensus" : "sell consensus";
      s.armed = false;
    } else if (c <= p.rhoLow) s.armed = true;
    return { value: c, threshold: p.rho, close, detail: { up, down } };
  },
  reset: gapless,
  invalidate(s, venue) {
    dropVenue(s.window, venue);
    s.armed = false;
  },
  example: {
    venues: V3,
    params: { rho: 1, rhoLow: 0.34, minFlow: 500, windowMs: 1000 },
    events: [
      trade(100, "A", 100, 10, 1),
      trade(200, "B", 100, 8, 1),
      trade(300, "C", 100, 6, -1),
      trade(400, "C", 100, 20, 1),
      trade(500, "A", 100, 5, 1),
      trade(1600, "A", 100, 1, -1),
    ],
    closes: [3],
  },
};

/* ----------------------------------------------------------------------------
 * 2. Flow disagreement
 * ------------------------------------------------------------------------- */

const disagreementRule: Rule = {
  id: "flow-disagreement",
  name: "Flow disagreement bars",
  needs: "trades",
  statistic: "Disagreement D",
  params: [
    param(
      "high",
      "Trigger level H",
      0.7,
      0.05,
      1,
      0.05,
      "fraction",
      "Disagreement that closes a bar.",
    ),
    param(
      "low",
      "Rearm level L",
      0.3,
      0,
      0.95,
      0.05,
      "fraction",
      "Disagreement must fall to this to rearm.",
    ),
    param(
      "minGross",
      "Minimum gross flow M",
      5e6,
      0,
      1e12,
      1000,
      "quote",
      "Below this the score is not acted on.",
    ),
    windowParam(),
  ],
  init: () => ({ window: [] as Flow[], armed: true }),
  step(s, e, view, p): Decision {
    roll(s.window, e, p.windowMs);
    const flows = sums(view.eligible, s.window);
    const gross = flows.reduce((a, f) => a + Math.abs(f), 0);
    const d = gross >= p.minGross ? disagreement(flows) : undefined;
    let close: string | undefined;
    if (d !== undefined) {
      if (s.armed && d >= p.high - 1e-12) {
        close = "venues disagree";
        s.armed = false;
      } else if (d <= p.low) s.armed = true;
    }
    return {
      value: d ?? null,
      threshold: p.high,
      close,
      detail: { gross },
    };
  },
  reset: gapless,
  invalidate(s, venue) {
    dropVenue(s.window, venue);
    s.armed = false;
  },
  example: {
    venues: V3,
    params: { high: 0.7, low: 0.3, minGross: 5e6, windowMs: 1000 },
    events: [
      trade(100, "A", 100, 50000, 1),
      trade(200, "C", 100, 10000, 1),
      trade(300, "B", 100, 40000, -1),
      trade(400, "B", 100, 1000, -1),
      trade(1500, "A", 100, 60000, 1),
      trade(1600, "B", 100, 45000, -1),
    ],
    closes: [2, 5],
  },
};

/* ----------------------------------------------------------------------------
 * 3. Price convergence
 * ------------------------------------------------------------------------- */

const midsOf = (view: View) =>
  Object.fromEntries(view.eligible.map((v) => [v, view.mid(v)]));

const convergence: Rule = {
  id: "price-convergence",
  name: "Price convergence bars",
  needs: "quotes",
  statistic: "Dispersion x (bps)",
  params: [
    param(
      "high",
      "Excursion level H",
      20,
      1,
      10000,
      1,
      "bps",
      "Markets must first be at least this far apart.",
    ),
    param(
      "low",
      "Agreement level L",
      5,
      0,
      1000,
      1,
      "bps",
      "Agreement region that closes the bar.",
    ),
    param(
      "holdMs",
      "Persistence",
      0,
      0,
      60000,
      100,
      "ms",
      "Time the markets must stay in agreement.",
    ),
  ],
  init: () => ({ armed: false, since: null as number | null, peak: 0 }),
  step(s, _e, view, p): Decision {
    if (view.eligible.length < view.venues.length) {
      s.since = null;
      return { value: null, threshold: p.low };
    }
    const mids = view.eligible.map(view.mid);
    const x = (1e4 * (Math.max(...mids) - Math.min(...mids))) / median(mids);
    let close: string | undefined;
    if (x >= p.high) {
      s.armed = true;
      s.peak = Math.max(s.peak, x);
    }
    if (s.armed && x <= p.low) {
      s.since ??= view.t;
      if (view.t - s.since >= p.holdMs) {
        close = "converged";
        s.armed = false;
      }
    } else s.since = null;
    return { value: x, threshold: p.low, close, detail: { peak: s.peak } };
  },
  reset(s) {
    s.peak = 0;
    s.since = null;
  },
  invalidate(s) {
    s.armed = false;
    s.since = null;
    s.peak = 0;
  },
  example: {
    venues: V3,
    params: { high: 20, low: 5, holdMs: 0 },
    events: [
      ...quoted(),
      quote(100, "B", 1003),
      quote(200, "B", 1001),
      quote(300, "B", 1000.5),
      quote(400, "C", 1000.2),
    ],
    closes: [5],
  },
};

/* ----------------------------------------------------------------------------
 * 4. Liquidity migration
 * ------------------------------------------------------------------------- */

const depth = (q: Quote) => q.bidQty + q.askQty;

const migration: Rule = {
  id: "liquidity-migration",
  name: "Liquidity migration bars",
  needs: "quotes",
  statistic: "Total variation distance",
  params: [
    param(
      "theta",
      "Distance threshold θ",
      0.2,
      0.01,
      1,
      0.01,
      "fraction",
      "Share of displayed liquidity that must have moved.",
    ),
    param(
      "minDepth",
      "Minimum total depth",
      10,
      0,
      1e9,
      1,
      "base",
      "Shares of a nearly empty market are not compared.",
    ),
  ],
  init: () => ({ ref: null as number[] | null, now: null as number[] | null }),
  step(s, _e, view, p): Decision {
    s.now = null;
    if (view.eligible.length < view.venues.length)
      return { value: null, threshold: p.theta };
    const d = view.venues.map((v) => depth(view.quotes[v]!));
    const total = d.reduce((a, b) => a + b, 0);
    if (total < p.minDepth) return { value: null, threshold: p.theta };
    s.now = d.map((x) => x / total);
    s.ref ??= s.now;
    const tv =
      s.now!.reduce(
        (a: number, w: number, i: number) => a + Math.abs(w - s.ref[i]),
        0,
      ) / 2;
    return {
      value: tv,
      threshold: p.theta,
      close: tv >= p.theta - 1e-12 ? "liquidity moved" : undefined,
      detail: { shares: s.now!.map((x: number) => x.toFixed(2)).join("/") },
    };
  },
  reset(s) {
    s.ref = s.now; // Re-anchor on the distribution that closed the bar.
  },
  invalidate(s) {
    s.ref = null;
    s.now = null;
  },
  example: {
    venues: V3,
    params: { theta: 0.2, minDepth: 10 },
    events: [
      quote(0, "A", 1000, 20, 20),
      quote(1, "B", 1000, 15, 15),
      quote(2, "C", 1000, 15, 15),
      quote(100, "A", 1000, 10, 10),
      quote(200, "B", 1000, 25, 25),
      quote(300, "B", 1000, 26, 26),
    ],
    closes: [4],
  },
};

/* ----------------------------------------------------------------------------
 * 5. Cross-venue propagation
 * ------------------------------------------------------------------------- */

type Candidate = {
  origin: string;
  dir: number;
  t0: number;
  base: Record<string, number>;
  confirmed: string[];
};

const propagation: Rule = {
  id: "cross-venue-propagation",
  name: "Cross-venue propagation bars",
  needs: "quotes",
  statistic: "Confirming venues",
  params: [
    param(
      "originBps",
      "Originating move",
      10,
      0.1,
      1000,
      0.1,
      "bps",
      "Single-update mid move that opens a candidate.",
    ),
    param(
      "confirmBps",
      "Confirming move",
      5,
      0.1,
      1000,
      0.1,
      "bps",
      "Move from its baseline that confirms a follower.",
    ),
    param("k", "Confirmations K", 2, 1, 64, 1, "venues", "Followers required."),
    param(
      "deadlineMs",
      "Deadline T",
      500,
      1,
      60000,
      100,
      "ms",
      "A candidate older than this is dropped.",
    ),
  ],
  init: () => ({
    mids: {} as Record<string, number>,
    c: null as Candidate | null,
  }),
  step(s, e, view, p): Decision {
    if (s.c && view.t - s.c.t0 > p.deadlineMs) s.c = null;
    let close: string | undefined;
    if (e.kind === "quote" && view.eligible.includes(e.venue)) {
      const mid = view.mid(e.venue);
      const before = s.mids[e.venue];
      const c: Candidate | null = s.c;
      if (c) {
        const from = c.base[e.venue];
        const move = from ? 1e4 * c.dir * (mid / from - 1) : 0;
        if (e.venue === c.origin) {
          if (move <= 0) s.c = null; // the originating move reversed
        } else if (move >= p.confirmBps && !c.confirmed.includes(e.venue))
          c.confirmed.push(e.venue);
        if (s.c && c.confirmed.length >= p.k) {
          close = `${c.origin} move confirmed`;
          s.c = null;
        }
      } else if (before !== undefined) {
        const move = 1e4 * (mid / before - 1);
        if (Math.abs(move) >= p.originBps)
          s.c = {
            origin: e.venue,
            dir: Math.sign(move),
            t0: view.t,
            // Followers are measured from what was known just before.
            base: { ...s.mids },
            confirmed: [],
          };
      }
      s.mids[e.venue] = mid;
    }
    const n = close ? p.k : (s.c?.confirmed.length ?? 0);
    return {
      value: n,
      threshold: p.k,
      close,
      detail: { origin: s.c?.origin ?? "none" },
    };
  },
  reset: gapless,
  invalidate(s, venue) {
    delete s.mids[venue];
    s.c = null;
  },
  example: {
    venues: V3,
    params: { originBps: 10, confirmBps: 5, k: 2, deadlineMs: 500 },
    events: [
      ...quoted(),
      quote(100, "A", 1002),
      quote(200, "B", 1001),
      quote(300, "C", 1000.8),
      quote(1000, "A", 1004),
      quote(1600, "B", 1003),
    ],
    closes: [5],
  },
};

/* ----------------------------------------------------------------------------
 * 6. Liquidity withdrawal
 * ------------------------------------------------------------------------- */

const withdrawal: Rule = {
  id: "liquidity-withdrawal",
  name: "Liquidity withdrawal bars",
  needs: "quotes",
  statistic: "Venues withdrawn",
  params: [
    param(
      "drop",
      "Relative drop φ",
      0.4,
      0.05,
      1,
      0.05,
      "fraction",
      "Fall from the recent maximum that counts as withdrawal.",
    ),
    param(
      "k",
      "Venues K",
      2,
      1,
      64,
      1,
      "venues",
      "Venues withdrawn at the same time.",
    ),
    param(
      "minBase",
      "Minimum baseline",
      10,
      0,
      1e9,
      1,
      "base",
      "A thinner baseline cannot withdraw.",
    ),
    windowParam(),
  ],
  init: () => ({
    history: {} as Record<string, [number, number][]>,
    armed: true,
  }),
  step(s, e, view, p): Decision {
    if (e.kind === "quote")
      (s.history[e.venue] ??= []).push([e.t, e.bidQty + e.askQty]);
    let n = 0;
    for (const v of view.eligible) {
      const h: [number, number][] = s.history[v];
      // Keep the value in force at the start of the window.
      while (h.length > 1 && h[1][0] <= view.t - p.windowMs) h.shift();
      const base = Math.max(...h.map((x) => x[1]));
      if (base >= p.minBase && 1 - depth(view.quotes[v]!) / base >= p.drop) n++;
    }
    let close: string | undefined;
    if (s.armed && n >= p.k) {
      close = `${n} venues withdrew`;
      s.armed = false;
    } else if (n === 0) s.armed = true;
    return { value: n, threshold: p.k, close };
  },
  reset: gapless,
  invalidate(s, venue) {
    delete s.history[venue];
    s.armed = false;
  },
  example: {
    venues: V3,
    params: { drop: 0.4, k: 2, minBase: 10, windowMs: 1000 },
    events: [
      ...quoted(),
      quote(100, "A", 1000, 5, 5),
      quote(200, "B", 1000, 4, 6),
      quote(300, "C", 1000, 5, 6),
      quote(2000, "A", 1000, 5, 5),
    ],
    closes: [4],
  },
};

/* ----------------------------------------------------------------------------
 * 7. Venue dominance
 * ------------------------------------------------------------------------- */

const dominance: Rule = {
  id: "venue-dominance",
  name: "Venue dominance bars",
  needs: "trades",
  statistic: "Largest share",
  params: [
    param(
      "share",
      "Dominance share σ",
      0.7,
      0.1,
      1,
      0.01,
      "fraction",
      "Share of bar notional that closes it.",
    ),
    param(
      "rearm",
      "Rearm share",
      0.5,
      0,
      0.99,
      0.01,
      "fraction",
      "The same venue must fall to this before it can fire again.",
    ),
    param(
      "minTotal",
      "Minimum total notional",
      10000,
      1,
      1e12,
      100,
      "quote",
      "Prevents a first trade from closing a bar.",
    ),
  ],
  init: () => ({
    total: {} as Record<string, number>,
    blocked: null as string | null,
  }),
  step(s, e, view, p): Decision {
    if (e.kind === "trade")
      s.total[e.venue] = (s.total[e.venue] ?? 0) + e.price * e.qty;
    let all = 0;
    let top = "";
    for (const v of view.venues) {
      all += s.total[v] ?? 0;
      if ((s.total[v] ?? 0) > (s.total[top] ?? 0)) top = v;
    }
    if (all < p.minTotal || view.eligible.length < view.venues.length)
      return { value: null, threshold: p.share, detail: { total: all } };
    if (s.blocked && (s.total[s.blocked] ?? 0) / all <= p.rearm)
      s.blocked = null;
    const share = s.total[top] / all;
    let close: string | undefined;
    if (share >= p.share && s.blocked !== top) {
      close = `${top} dominates`;
      s.blocked = top;
    }
    return {
      value: share,
      threshold: p.share,
      close,
      detail: { total: all, top },
    };
  },
  reset(s) {
    s.total = {};
  },
  invalidate(s) {
    s.total = {};
  },
  example: {
    venues: V3,
    params: { share: 0.7, rearm: 0.5, minTotal: 10000 },
    events: [
      trade(100, "A", 100, 30, 1),
      trade(200, "B", 100, 20, -1),
      trade(300, "A", 100, 80, 1),
      trade(400, "A", 100, 200, 1),
      trade(500, "B", 100, 200, -1),
      trade(600, "A", 100, 500, 1),
    ],
    closes: [2, 5],
  },
};

/* ----------------------------------------------------------------------------
 * 8. Distributed absorption
 * ------------------------------------------------------------------------- */

const absorption: Rule = {
  id: "distributed-absorption",
  name: "Distributed absorption bars",
  needs: "quotes",
  statistic: "One-sided aggressive notional",
  params: [
    param(
      "amount",
      "Aggressive notional A",
      100000,
      1,
      1e12,
      1000,
      "quote",
      "One-sided notional that must accumulate.",
    ),
    param(
      "minVenue",
      "Venue contribution",
      20000,
      0,
      1e12,
      1000,
      "quote",
      "Notional that makes a venue a participant.",
    ),
    param("k", "Participants K", 2, 1, 64, 1, "venues", "Participants needed."),
    param(
      "maxMove",
      "Displacement limit δ",
      5,
      0,
      1000,
      0.5,
      "bps",
      "Consolidated movement that ends the episode.",
    ),
    param(
      "holdMs",
      "Persistence",
      0,
      0,
      60000,
      100,
      "ms",
      "Time the condition must hold.",
    ),
  ],
  init: () => ({
    buy: {} as Record<string, number>,
    sell: {} as Record<string, number>,
    ref: null as number | null,
    since: null as number | null,
  }),
  step(s, e, view, p): Decision {
    if (view.eligible.length < view.venues.length)
      return { value: null, threshold: p.amount };
    const ref = median(view.eligible.map(view.mid));
    s.ref ??= ref;
    if (e.kind === "trade") {
      const book = e.side === 1 ? s.buy : s.sell;
      book[e.venue] = (book[e.venue] ?? 0) + e.price * e.qty;
    }
    const move = 1e4 * Math.abs(ref / s.ref - 1);
    if (move > p.maxMove) {
      // Price gave way: restart the episode here, the bar stays open.
      s.buy = {};
      s.sell = {};
      s.ref = ref;
      s.since = null;
      return { value: 0, threshold: p.amount, detail: { move } };
    }
    const total = (m: Record<string, number>) =>
      Object.values(m).reduce((a, b) => a + b, 0);
    const side = total(s.buy) >= total(s.sell) ? s.buy : s.sell;
    const x = total(side);
    const n = view.venues.filter(
      (v) => (side[v] ?? 0) >= p.minVenue && (side[v] ?? 0) > 0,
    ).length;
    let close: string | undefined;
    if (x >= p.amount && n >= p.k) {
      s.since ??= view.t;
      if (view.t - s.since >= p.holdMs)
        close = side === s.buy ? "buying absorbed" : "selling absorbed";
    } else s.since = null;
    return {
      value: x,
      threshold: p.amount,
      close,
      detail: { participants: n, move },
    };
  },
  reset(s) {
    s.buy = {};
    s.sell = {};
    s.ref = null;
    s.since = null;
  },
  invalidate(s) {
    s.buy = {};
    s.sell = {};
    s.ref = null;
    s.since = null;
  },
  example: {
    venues: V3,
    params: {
      amount: 100000,
      minVenue: 20000,
      k: 2,
      maxMove: 5,
      holdMs: 0,
    },
    events: [
      ...quoted(),
      trade(100, "A", 999.5, 50, -1),
      trade(200, "B", 999.5, 30, -1),
      quote(250, "A", 999.8),
      trade(300, "C", 999.5, 25, -1),
    ],
    closes: [6],
  },
};

/* ----------------------------------------------------------------------------
 * 9. Market participation
 * ------------------------------------------------------------------------- */

const participation: Rule = {
  id: "market-participation",
  name: "Market participation bars",
  needs: "trades",
  statistic: "Qualified venues",
  params: [
    param("k", "Venues K", 3, 1, 64, 1, "venues", "Qualified venues required."),
    param(
      "minVenue",
      "Minimum contribution",
      5000,
      1,
      1e12,
      100,
      "quote",
      "Bar notional that qualifies a venue.",
    ),
  ],
  init: () => ({ total: {} as Record<string, number> }),
  step(s, e, view, p): Decision {
    if (e.kind === "trade")
      s.total[e.venue] = (s.total[e.venue] ?? 0) + e.price * e.qty;
    const n = view.venues.filter((v) => (s.total[v] ?? 0) >= p.minVenue).length;
    return {
      value: n,
      threshold: p.k,
      close: n >= p.k ? `${n} venues participated` : undefined,
    };
  },
  reset(s) {
    s.total = {};
  },
  invalidate(s) {
    s.total = {};
  },
  example: {
    venues: V3,
    params: { k: 3, minVenue: 5000 },
    events: [
      trade(100, "A", 100, 500, 1),
      trade(200, "B", 100, 60, -1),
      trade(300, "C", 100, 20, 1),
      trade(400, "C", 100, 40, 1),
      trade(500, "A", 100, 60, -1),
      trade(600, "B", 100, 60, 1),
      trade(700, "C", 100, 60, 1),
    ],
    closes: [3, 6],
  },
};

/* ----------------------------------------------------------------------------
 * 10. Consensus breakout
 * ------------------------------------------------------------------------- */

const breakout: Rule = {
  id: "consensus-breakout",
  name: "Consensus breakout bars",
  needs: "quotes",
  statistic: "Venues beyond the zone",
  params: [
    param(
      "low",
      "Zone low",
      995,
      0,
      1e9,
      0.5,
      "price",
      "Lower edge of a previously established region.",
    ),
    param(
      "high",
      "Zone high",
      1002,
      0,
      1e9,
      0.5,
      "price",
      "Upper edge of the region.",
    ),
    param(
      "buffer",
      "Buffer b",
      0.5,
      0,
      1000,
      0.5,
      "price",
      "Distance beyond the edge that counts.",
    ),
    param(
      "k",
      "Venues K",
      2,
      1,
      64,
      1,
      "venues",
      "Venues that must be beyond.",
    ),
    param(
      "holdMs",
      "Hold time",
      0,
      0,
      60000,
      100,
      "ms",
      "Time each venue must stay beyond.",
    ),
  ],
  init: () => ({
    since: {} as Record<string, { dir: number; t: number }>,
    armed: false,
  }),
  step(s, _e, view, p): Decision {
    let up = 0;
    let down = 0;
    let outside = 0;
    for (const v of view.venues) {
      if (!view.eligible.includes(v)) {
        delete s.since[v];
        continue;
      }
      const mid = view.mid(v);
      const dir =
        mid >= p.high + p.buffer ? 1 : mid <= p.low - p.buffer ? -1 : 0;
      if (!dir) delete s.since[v];
      else {
        outside++;
        if (s.since[v]?.dir !== dir) s.since[v] = { dir, t: view.t };
        if (view.t - s.since[v].t >= p.holdMs) dir > 0 ? up++ : down++;
      }
    }
    let close: string | undefined;
    if (s.armed && Math.max(up, down) >= p.k) {
      close = up >= down ? "breakout up" : "breakout down";
      s.armed = false;
    } else if (outside === 0 && view.eligible.length === view.venues.length)
      s.armed = true;
    return { value: Math.max(up, down), threshold: p.k, close };
  },
  reset: gapless,
  invalidate(s, venue) {
    delete s.since[venue];
    s.armed = false;
  },
  example: {
    venues: V3,
    params: { low: 995, high: 1002, buffer: 0.5, k: 2, holdMs: 0 },
    events: [
      ...quoted(),
      quote(100, "A", 1003),
      quote(200, "B", 1003),
      quote(300, "C", 1003),
      ...V3.map((v, i) => quote(400 + i, v, 1000)),
      quote(500, "B", 994),
      quote(600, "C", 994),
    ],
    closes: [4, 10],
  },
};

/* ----------------------------------------------------------------------------
 * 11. Leadership transition
 * ------------------------------------------------------------------------- */

const leadership: Rule = {
  id: "leadership-transition",
  name: "Leadership transition bars",
  needs: "quotes",
  statistic: "Leader share of first moves",
  params: [
    param(
      "episodes",
      "Episodes M",
      4,
      2,
      1000,
      1,
      "episodes",
      "Recent episodes the estimate uses.",
    ),
    param(
      "share",
      "Leader share σ",
      0.75,
      0.5,
      1,
      0.05,
      "fraction",
      "Share needed to call a venue the leader.",
    ),
    param(
      "holdMs",
      "Stability D",
      300,
      0,
      600000,
      100,
      "ms",
      "Time the new leader must persist.",
    ),
    param(
      "quietMs",
      "Episode separation",
      500,
      1,
      60000,
      100,
      "ms",
      "Moves closer than this to an episode start follow it.",
    ),
    param(
      "moveBps",
      "Minimum move",
      5,
      0.1,
      1000,
      0.1,
      "bps",
      "Smaller mid changes are ignored.",
    ),
  ],
  init: () => ({
    mids: {} as Record<string, number>,
    first: [] as string[],
    start: null as number | null,
    confirmed: null as string | null,
    candidate: null as { venue: string; t: number } | null,
  }),
  step(s, e, view, p): Decision {
    if (e.kind === "quote" && view.eligible.includes(e.venue)) {
      const mid = view.mid(e.venue);
      const before = s.mids[e.venue];
      s.mids[e.venue] = mid;
      if (
        before !== undefined &&
        1e4 * Math.abs(mid / before - 1) >= p.moveBps &&
        (s.start === null || view.t - s.start > p.quietMs)
      ) {
        s.start = view.t;
        s.first.push(e.venue);
        if (s.first.length > p.episodes) s.first.shift();
      }
    }
    let leader: string | null = null;
    let share = 0;
    if (s.first.length >= p.episodes)
      for (const v of view.venues) {
        const x =
          s.first.filter((f: string) => f === v).length / s.first.length;
        if (x > share) [share, leader] = [x, x >= p.share ? v : null];
      }
    let close: string | undefined;
    if (leader !== null) {
      s.confirmed ??= leader; // the first estimate is not a transition
      if (leader === s.confirmed) s.candidate = null;
      else {
        if (s.candidate?.venue !== leader)
          s.candidate = { venue: leader, t: view.t };
        if (view.t - s.candidate!.t >= p.holdMs) {
          close = `leader ${s.confirmed} to ${leader}`;
          s.confirmed = leader;
          s.candidate = null;
        }
      }
    } else s.candidate = null;
    return {
      value: s.first.length >= p.episodes ? share : null,
      threshold: p.share,
      close,
      detail: { leader: s.confirmed ?? "none", window: s.first.join("") },
    };
  },
  reset: gapless,
  invalidate(s) {
    s.mids = {};
    s.first = [];
    s.start = null;
    s.confirmed = null;
    s.candidate = null;
  },
  example: {
    venues: ["A", "B"],
    params: {
      episodes: 4,
      share: 0.75,
      holdMs: 300,
      quietMs: 500,
      moveBps: 5,
    },
    events: [
      quote(0, "A", 1000),
      quote(1, "B", 1000),
      // Each pair is one episode: the first mover, then the follower.
      ...["A", "A", "A", "A", "B", "B", "B"].flatMap((lead, i) => {
        const mid = 1000 + (i % 2 ? 0 : 2);
        const other = lead === "A" ? "B" : "A";
        return [
          quote(1000 * (i + 1), lead, mid),
          quote(1000 * (i + 1) + 100, other, mid),
        ];
      }),
      { t: 7500, venue: "", kind: "timer" },
    ],
    closes: [16],
  },
};

/* ----------------------------------------------------------------------------
 * 12. Spatial agreement
 * ------------------------------------------------------------------------- */

export function profile(
  trades: { venue: string; price: number; size: number }[],
  venue: string,
  binWidth: number,
) {
  const bins = new Map<number, number>();
  for (const x of trades)
    if (x.venue === venue) {
      const bin = Math.floor(x.price / binWidth);
      bins.set(bin, (bins.get(bin) ?? 0) + x.size);
    }
  return bins;
}

const spatial: Rule = {
  id: "spatial-agreement",
  name: "Spatial agreement bars",
  needs: "trades",
  statistic: "Mean pairwise overlap",
  params: [
    param(
      "bin",
      "Bin width h",
      1,
      0.01,
      1e6,
      0.01,
      "price",
      "Common spatial grid.",
    ),
    param(
      "high",
      "Trigger overlap H",
      0.6,
      0.05,
      1,
      0.05,
      "fraction",
      "Overlap that closes a bar.",
    ),
    param(
      "low",
      "Rearm overlap L",
      0.3,
      0,
      0.95,
      0.05,
      "fraction",
      "Overlap must fall to this to rearm.",
    ),
    param(
      "minVenue",
      "Minimum venue notional",
      10000,
      0,
      1e12,
      1000,
      "quote",
      "A venue with less has no profile.",
    ),
    param("k", "Participants K", 3, 2, 64, 1, "venues", "Profiles required."),
    windowParam(10000),
  ],
  init: () => ({ window: [] as Flow[], armed: true }),
  step(s, e, view, p): Decision {
    roll(s.window, e, p.windowMs);
    const profiles = view.eligible
      .map((v) =>
        profile(
          s.window.map((f: Flow) => ({
            venue: f.venue,
            price: f.price,
            size: Math.abs(f.signed),
          })),
          v,
          p.bin,
        ),
      )
      .filter((h) => {
        const total = [...h.values()].reduce((a, b) => a + b, 0);
        return total > 0 && total >= p.minVenue;
      });
    const o = profiles.length >= p.k ? overlap(profiles) : null;
    let close: string | undefined;
    if (o !== null && s.armed && o >= p.high - 1e-12) {
      close = "profiles overlap";
      s.armed = false;
    } else if (o === null || o <= p.low) s.armed = true;
    return {
      value: o,
      threshold: p.high,
      close,
      detail: { participants: profiles.length },
    };
  },
  reset: gapless,
  invalidate(s, venue) {
    dropVenue(s.window, venue);
    s.armed = false;
  },
  example: {
    venues: V3,
    params: {
      bin: 1,
      high: 0.6,
      low: 0.3,
      minVenue: 10000,
      k: 3,
      windowMs: 10000,
    },
    events: [
      trade(100, "A", 100.2, 200, -1),
      trade(200, "B", 101.2, 200, -1),
      trade(300, "C", 102.2, 200, 1),
      trade(400, "B", 100.4, 600, -1),
      trade(500, "C", 100.6, 600, -1),
      trade(600, "A", 100.1, 100, -1),
    ],
    closes: [4],
  },
};

/* ----------------------------------------------------------------------------
 * 13. Cross-venue divergence, extended to a group
 * ------------------------------------------------------------------------- */

const references = ["anchor", "median", "leave-one-out"] as const;

const groupDivergence: Rule = {
  id: "multi-venue-divergence",
  name: "Multi-venue divergence bars",
  needs: "quotes",
  statistic: "Largest divergence (bps)",
  params: [
    param(
      "high",
      "Trigger level H",
      15,
      0.1,
      10000,
      0.1,
      "bps",
      "Divergence that closes a bar.",
    ),
    param(
      "low",
      "Rearm level L",
      5,
      0,
      1000,
      0.1,
      "bps",
      "Agreement needed to rearm.",
    ),
    param(
      "reference",
      "Reference",
      1,
      0,
      2,
      1,
      "0 anchor, 1 median, 2 leave-one-out",
      "What each venue is compared with.",
    ),
    param(
      "minVenues",
      "Minimum venues",
      2,
      2,
      64,
      1,
      "venues",
      "Fewer fresh venues make the statistic undefined.",
    ),
  ],
  init: (_p, venues) => ({ armed: false, anchor: venues[venues.length - 1] }),
  step(s, e, view, p): Decision {
    const d =
      e.kind !== "timer" && view.eligible.length >= p.minVenues
        ? divergenceBps(midsOf(view), references[p.reference], s.anchor)
        : null;
    let close: string | undefined;
    if (d !== null && e.kind === "quote") {
      if (s.armed && d >= p.high) {
        close = "divergence";
        s.armed = false;
      } else if (d <= p.low) s.armed = true;
    }
    return { value: d, threshold: p.high, close };
  },
  reset: gapless,
  invalidate(s) {
    s.armed = false;
  },
  example: {
    venues: V3,
    params: { high: 15, low: 5, reference: 1, minVenues: 3 },
    events: [
      ...quoted(),
      quote(100, "A", 1002),
      quote(200, "A", 1003),
      quote(300, "A", 1000),
      quote(400, "B", 998),
    ],
    closes: [3, 6],
  },
};

export const rules: Rule[] = [
  consensus,
  disagreementRule,
  convergence,
  migration,
  propagation,
  withdrawal,
  dominance,
  absorption,
  participation,
  breakout,
  leadership,
  spatial,
  groupDivergence,
];

export function rule(id: string) {
  const found = rules.find((r) => r.id === id);
  if (!found) throw Error("Unknown multi-venue rule: " + id);
  return found;
}

export const runExample = (r: Rule) =>
  runRule(r, r.example.events, {
    venues: r.example.venues,
    params: r.example.params,
  });

/* ----------------------------------------------------------------------------
 * External sampling clock
 * ------------------------------------------------------------------------- */

export type Fill = "null" | "carry" | "quote";

export type ExternalRow = {
  id: number;
  /** Event index that closed the clock bar. */
  boundary: number;
  availableTime: number;
  clockNotional: number;
  open: number | null;
  high: number | null;
  low: number | null;
  close: number | null;
  volume: number;
  notional: number;
  trades: number;
  empty: boolean;
  /** Price fields were filled by policy, not traded in the interval. */
  filled: boolean;
  lastPrice: number | null;
  lastPriceAgeMs: number | null;
};

/** Dollar clock on the sources; OHLCV of the target only. */
export function externalClock(
  events: MvEvent[],
  o: { sources: string[]; target: string; threshold: number; fill?: Fill },
) {
  if (!(o.threshold > 0)) throw Error("threshold must be positive");
  const fill = o.fill ?? "null";
  const rows: ExternalRow[] = [];
  let clock = 0;
  let last: { price: number; t: number } | null = null;
  let mid: number | null = null;
  const fresh = () => ({
    open: null as number | null,
    high: null as number | null,
    low: null as number | null,
    close: null as number | null,
    volume: 0,
    notional: 0,
    trades: 0,
  });
  let bar = fresh();
  events.forEach((e, i) => {
    if (e.kind === "gap") {
      if (e.venue === o.target) {
        last = null;
        mid = null;
      }
      // A source gap breaks the clock; the open interval is discarded.
      if (e.venue === o.target || o.sources.includes(e.venue)) {
        clock = 0;
        bar = fresh();
      }
      return;
    }
    if (e.venue === o.target) {
      if (e.kind === "quote") mid = (e.bid + e.ask) / 2;
      if (e.kind === "trade") {
        bar.open ??= e.price;
        bar.high = Math.max(bar.high ?? e.price, e.price);
        bar.low = Math.min(bar.low ?? e.price, e.price);
        bar.close = e.price;
        bar.volume += e.qty;
        bar.notional += e.price * e.qty;
        bar.trades += 1;
        last = { price: e.price, t: e.t };
      }
    }
    if (e.kind !== "trade" || !o.sources.includes(e.venue)) return;
    clock += e.price * e.qty;
    if (clock < o.threshold) return;
    const empty = bar.trades === 0;
    const filler = !empty
      ? null
      : fill === "carry"
        ? (last?.price ?? null)
        : fill === "quote"
          ? mid
          : null;
    rows.push({
      id: rows.length,
      boundary: i,
      availableTime: e.t,
      clockNotional: clock,
      ...bar,
      ...(filler === null
        ? {}
        : { open: filler, high: filler, low: filler, close: filler }),
      empty,
      filled: filler !== null,
      lastPrice: last?.price ?? null,
      lastPriceAgeMs: last ? e.t - last.t : null,
    });
    clock = 0;
    bar = fresh();
  });
  return { rows, pending: { clock, ...bar } };
}

/** The six events of the worked example, from the shared fixtures. */
export const externalExample: MvEvent[] = externalClockExample.map((e) =>
  trade(e.receiptTime * 100, venueNames[e.venue], e.price, e.qty, e.side),
);
