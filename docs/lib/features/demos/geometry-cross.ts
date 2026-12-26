// Cross-market quantities from two venues' latest quotes, or short paired series.
import type { MarketEvent, Venue } from "../../sampling/types";
import type { Params, StreamDemo } from "../types";
import {
  none,
  param,
  parts,
  sequence,
  show,
  sum,
  mean,
} from "./geometry-common";

export type Quote = {
  t: number;
  bid: number;
  ask: number;
  depth: number;
};
type State = Partial<Record<Venue, Quote>>;

const fresh = param(
  "a",
  "a_max",
  "Freshness limit",
  1000,
  [1, 60000, 1],
  "ms",
  "Largest age of a venue's latest quote",
  "accepts older quotes",
);

export const quote = (
  venue: Venue,
  t: number,
  bid: number,
  ask: number,
  qty: number,
): MarketEvent => ({
  kind: "book",
  venue,
  t,
  bids: [[bid, qty]],
  asks: [[ask, qty]],
});

export const venueEvents: MarketEvent[] = [
  {
    kind: "book",
    venue: "A",
    t: 0,
    bids: [[1000, 5]],
    asks: [[1002, 7]],
  },
  quote("B", 100, 1001, 1003, 2),
  quote("A", 200, 1004, 1006, 3),
  { kind: "timer", t: 1500 },
  quote("B", 1600, 1003, 1005, 2),
  quote("A", 1700, 1004, 1006, 3),
];

const mid = (q: Quote) => (q.bid + q.ask) / 2;

function twoVenue(
  id: string,
  title: string,
  value: (a: Quote, b: Quote) => number,
  vars: (a: Quote, b: Quote) => Record<string, number>,
  values: (number | null)[],
): StreamDemo<State> {
  return {
    kind: "stream",
    id,
    title,
    params: [fresh],
    init: () => ({}),
    step(state, event, p: Params) {
      let next = state;
      if (event.kind === "gap") {
        // A gap that names no venue invalidates both legs.
        next = event.venue ? { ...state } : {};
        if (event.venue) delete next[event.venue];
      } else if (event.kind === "book") {
        const venue = event.venue ?? "A";
        const [bid, ask] = [event.bids[0], event.asks[0]];
        next = { ...state };
        if (bid && ask && bid[0] < ask[0])
          next[venue] = {
            t: event.t,
            bid: bid[0],
            ask: ask[0],
            depth: sum([...event.bids, ...event.asks].map((l) => l[1])),
          };
        else delete next[venue];
      }
      const { A, B } = next;
      if (!A || !B || Math.max(event.t - A.t, event.t - B.t) > p.a)
        return {
          state: next,
          value: null,
          vars: { reason: "missing or stale quote" },
        };
      return { state: next, value: value(A, B), vars: vars(A, B) };
    },
    example: { events: venueEvents, params: { a: 1000 }, values },
  };
}

const mids = (a: Quote, b: Quote) => ({ m_A: mid(a), m_B: mid(b) });
const bps = (x: number, y: number) => 1e4 * (x / y - 1);

const demoPrice = twoVenue(
  "cross-market/venue-price-difference",
  "Cross-venue price difference",
  (a, b) => mid(a) - mid(b),
  mids,
  [null, -1, 3, null, null, 1],
);
const demoGap = twoVenue(
  "cross-market/venue-spread",
  "Cross-venue executable gap",
  (a, b) => Math.max(a.bid - b.ask, b.bid - a.ask),
  (a, b) => ({ "b_A − a_B": a.bid - b.ask, "b_B − a_A": b.bid - a.ask }),
  [null, -1, 1, null, null, -1],
);
const demoDivergence = twoVenue(
  "cross-market/venue-mid-divergence",
  "Cross-venue mid divergence in basis points",
  (a, b) => bps(mid(a), mid(b)),
  mids,
  [null, bps(1001, 1002), bps(1005, 1002), null, null, bps(1005, 1004)],
);
const demoLiquidity = twoVenue(
  "cross-market/venue-liquidity-imbalance",
  "Cross-venue displayed liquidity imbalance",
  (a, b) => (a.depth - b.depth) / (a.depth + b.depth),
  (a, b) => ({ D_A: a.depth, D_B: b.depth }),
  [null, 0.5, 0.2, null, null, 0.2],
);
const demoPerp = twoVenue(
  "derivatives/spot-perpetual-basis",
  "Spot–perpetual basis (A spot, B perpetual)",
  (a, b) => bps(mid(b), mid(a)),
  (a, b) => ({ spot: mid(a), perpetual: mid(b) }),
  [null, bps(1002, 1001), bps(1002, 1005), null, null, bps(1004, 1005)],
);

export const pearson = (x: number[], y: number[]) => {
  if (x.length < 2) return null;
  const mx = mean(x);
  const my = mean(y);
  const sxy = sum(x.map((v, i) => (v - mx) * (y[i] - my)));
  const d = Math.sqrt(
    sum(x.map((v) => (v - mx) ** 2)) * sum(y.map((v) => (v - my) ** 2)),
  );
  return d > 0 ? sxy / d : null;
};

const halves = "Series of market A, then series of market B";

const demoReturn = sequence(
  "cross-market/return-difference",
  "Cross-market log return difference",
  "A before, A now, B before, B now",
  [],
  (x) => {
    if (x.length !== 4 || !x.every((v) => v > 0))
      return none("need four positive prices");
    const a = Math.log(x[1] / x[0]);
    const b = Math.log(x[3] / x[2]);
    return { value: a - b, vars: { r_A: a, r_B: b } };
  },
  { input: [100, 101, 50, 50], value: Math.log(1.01) },
);

const demoFlow = sequence(
  "cross-market/flow-difference",
  "Cross-market normalised flow difference",
  "Buy A, sell A, buy B, sell B",
  [],
  (x) => {
    if (x.length !== 4 || !x.every((v) => v >= 0))
      return none("need four non-negative volumes");
    if (!(x[0] + x[1]) || !(x[2] + x[3])) return none("a market did not trade");
    const a = (x[0] - x[1]) / (x[0] + x[1]);
    const b = (x[2] - x[3]) / (x[2] + x[3]);
    return { value: a - b, vars: { I_A: a, I_B: b } };
  },
  { input: [6, 2, 30, 50], value: 0.75 },
);

export function lagged(x: number[], y: number[], L: number) {
  const out: { lag: number; r: number | null }[] = [];
  for (let lag = -L; lag <= L; lag++) {
    const a = lag >= 0 ? x.slice(0, x.length - lag) : x.slice(-lag);
    const b = lag >= 0 ? y.slice(lag) : y.slice(0, y.length + lag);
    out.push({ lag, r: pearson(a, b) });
  }
  return out;
}

const demoLead = sequence(
  "cross-market/lead-lag",
  "Lag of largest absolute cross-correlation",
  halves,
  [
    param(
      "L",
      "L",
      "Largest lag",
      2,
      [0, 20, 1],
      "intervals",
      "Lags from −L to L are compared",
      "searches further and uses fewer pairs per lag",
    ),
  ],
  (input, p) => {
    const s = parts(input, 2);
    if (!s || s[0].length < p.L + 2) return none("series too short for L");
    const all = lagged(s[0], s[1], p.L);
    const best = all
      .filter((c) => c.r !== null)
      .sort(
        (a, b) =>
          Math.abs(b.r!) - Math.abs(a.r!) || Math.abs(a.lag) - Math.abs(b.lag),
      )[0];
    if (!best) return none();
    return {
      value: best.lag,
      vars: { "correlation at that lag": best.r },
      series: all.map((c) => c.r),
    };
  },
  {
    input: [1, -1, 2, 0, -2, 1, 0, 0, 1, -1, 2, 0, -2, 1],
    params: { L: 2 },
    value: 1,
  },
);

const demoCorrelation = sequence(
  "cross-market/cross-correlation",
  "Cross-market correlation of interval returns",
  halves,
  [],
  (input) => {
    const s = parts(input, 2);
    const r = s && pearson(s[0], s[1]);
    if (!s || r === null) return none("need two non-constant series");
    return { value: r, vars: { pairs: s[0].length } };
  },
  { input: [1, 2, 3, 4, 2, 1, 4, 3], value: 0.6 },
);

const demoSync = sequence(
  "cross-market/synchronization",
  "Directional concordance of two markets",
  halves,
  [],
  (input) => {
    const s = parts(input, 2);
    if (!s) return none("need two series of equal length");
    let both = 0;
    let agree = 0;
    s[0].forEach((v, i) => {
      if (v && s[1][i]) {
        both++;
        if (Math.sign(v) === Math.sign(s[1][i])) agree++;
      }
    });
    if (!both) return none("no interval in which both moved");
    return { value: agree / both, vars: { agree, "both moved": both } };
  },
  { input: [1, -1, 0, 2, 1, 2, 1, 3, -1, 1], value: 0.5 },
);

const demoConsolidated = sequence(
  "cross-market/consolidated-profile",
  "Consolidated price-level profile",
  "Venue A quantity per common bin, then venue B",
  [],
  (input) => {
    const s = parts(input, 2);
    if (!s) return none("need two profiles on the same bins");
    const c = s[0].map((v, i) => v + s[1][i]);
    return { value: sum(c), vars: { consolidated: show(c) }, series: c };
  },
  { input: [3, 5, 2, 1, 0, 4], value: 15 },
);

export const crossDemos = [
  demoPrice,
  demoGap,
  demoDivergence,
  demoLiquidity,
  demoPerp,
  demoReturn,
  demoFlow,
  demoLead,
  demoCorrelation,
  demoSync,
  demoConsolidated,
];
