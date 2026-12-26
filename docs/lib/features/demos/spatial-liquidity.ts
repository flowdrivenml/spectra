// Liquidity dynamics and absorption demonstrations.
import type { Demo } from "../types";
import { best, emptyTrack, midOf, track, type Track } from "./spatial-state";
import {
  bids,
  buy,
  option,
  priceParam,
  sell,
  streamDemo,
} from "./spatial-stream";

type Flow = { level: Track; draft: number | null; p: number; w: number };
const noFlow: Flow = { level: emptyTrack, draft: null, p: 0, w: 0 };

const provision = streamDemo<Flow>(
  "liquidity/liquidity-provision-withdrawal",
  "Conservation identity against the drafted difference",
  [
    priceParam,
    option(
      "output",
      "Output",
      0,
      0,
      3,
      1,
      "0 net A - C, 1 summed provision, 2 summed withdrawal, 3 drafted difference",
    ),
  ],
  [
    bids(0, [
      [99, 10],
      [98, 5],
    ]),
    bids(100, [
      [99, 10],
      [98, 5],
    ]),
    sell(150, 5),
    bids(200, [
      [99, 10],
      [98, 5],
    ]),
    bids(300, [
      [99, 4],
      [98, 5],
    ]),
  ],
  [null, 0, null, 5, -6],
  () => noFlow,
  (state, event, params) => {
    const { state: level, transition: x } = track(
      state.level,
      event,
      params.price,
    );
    let next: Flow = { ...state, level };
    let value: number | null = null;
    let drafted: number | null = null;
    if (event.kind === "gap") next = { ...noFlow, p: state.p, w: state.w };
    else if (event.kind === "book") {
      // The basic form differences (depth - volume traded in the interval).
      const current = level.d === null ? null : level.d - (x?.executed ?? 0);
      drafted =
        current === null || state.draft === null ? null : current - state.draft;
      next = {
        level,
        draft: current,
        p: state.p + Math.max(x?.net ?? 0, 0),
        w: state.w + Math.max(-(x?.net ?? 0), 0),
      };
      if (x) value = [x.net, next.p, next.w, drafted!][params.output];
    }
    return {
      state: next,
      value,
      vars: {
        depthChange: x?.change ?? null,
        executed: x?.executed ?? null,
        net: x?.net ?? null,
        draftedDifference: drafted,
      },
    };
  },
);

type Refill = {
  level: Track;
  deficit: number;
  refilled: number;
  executed: number;
};
const noRefill: Refill = {
  level: emptyTrack,
  deficit: 0,
  refilled: 0,
  executed: 0,
};

/** Executed size that later reappears as displayed size at the same price. */
function refill(
  state: Refill,
  event: Parameters<typeof track>[1],
  price: number,
) {
  if (event.kind === "gap")
    return {
      state: { ...state, level: emptyTrack, deficit: 0 },
      amount: 0,
    };
  const { state: level, transition: x } = track(state.level, event, price);
  if (event.kind === "book" && level.d === null)
    return { state: { ...state, level, deficit: 0 }, amount: 0 };
  if (!x) return { state: { ...state, level }, amount: 0 };
  const owed = state.deficit + x.executed;
  const amount = Math.min(Math.max(x.net, 0), owed);
  return {
    state: {
      level,
      deficit: owed - amount,
      refilled: state.refilled + amount,
      executed: state.executed + x.executed,
    },
    amount,
  };
}

const replenishment = streamDemo<Refill>(
  "liquidity/liquidity-replenishment",
  "Share of executed size that reappears",
  [priceParam],
  [
    bids(0, [[99, 10]]),
    sell(100, 6),
    bids(200, [[99, 8]]),
    bids(300, [[99, 12]]),
  ],
  [null, null, 2 / 3, 1],
  () => noRefill,
  (state, event, params) => {
    const r = refill(state, event, params.price);
    const s = r.state;
    return {
      state: s,
      value: s.executed ? s.refilled / s.executed : null,
      vars: {
        refilledNow: r.amount,
        refilled: s.refilled,
        executed: s.executed,
        deficit: s.deficit,
      },
    };
  },
);

type Kept = { level: Track; start: number | null; low: number; e: number };
const noKept: Kept = { level: emptyTrack, start: null, low: 0, e: 0 };

const retention = streamDemo<Kept>(
  "liquidity/liquidity-retention",
  "Retention and consumption of the starting size",
  [
    priceParam,
    option("output", "Output", 0, 0, 1, 1, "0 retention, 1 consumption"),
  ],
  [
    bids(0, [[99, 10]]),
    sell(100, 6),
    bids(200, [[99, 4]]),
    bids(300, [[99, 9]]),
  ],
  [1, 1, 0.4, 0.4],
  () => noKept,
  (state, event, params) => {
    if (event.kind === "gap") return { state: noKept, value: null, vars: {} };
    const { state: level } = track(state.level, event, params.price);
    let next: Kept = { ...state, level };
    if (event.kind === "book") {
      if (level.d === null) next = noKept;
      else if (state.start === null) {
        if (level.d > 0) next = { level, start: level.d, low: level.d, e: 0 };
      } else next = { ...next, low: Math.min(state.low, level.d) };
    } else if (
      event.kind === "trade" &&
      event.side === -1 &&
      event.price === params.price &&
      state.start !== null
    )
      next = { ...next, e: state.e + event.qty };
    const value =
      next.start === null
        ? null
        : params.output
          ? next.e / next.start
          : next.low / next.start;
    return {
      state: next,
      value,
      vars: { start: next.start, minimum: next.low, executed: next.e },
    };
  },
);

type Turn = {
  level: Track;
  first: number | null;
  t: number;
  area: number;
  flow: number;
  pending: number;
};
const noTurn: Turn = {
  level: emptyTrack,
  first: null,
  t: 0,
  area: 0,
  flow: 0,
  pending: 0,
};

const turnover = streamDemo<Turn>(
  "liquidity/liquidity-turnover",
  "Observed flow at a price over its average displayed size",
  [priceParam],
  [
    bids(0, [[99, 10]]),
    sell(500, 5),
    bids(500, [[99, 10]]),
    bids(1000, [[99, 10]]),
  ],
  [null, 0.5, 1, 1],
  () => noTurn,
  (state, event, params) => {
    if (event.kind === "gap") return { state: noTurn, value: null, vars: {} };
    const { state: level, transition: x } = track(
      state.level,
      event,
      params.price,
    );
    let next: Turn = { ...state, level };
    if (state.first !== null && state.level.d !== null) {
      next = {
        ...next,
        t: event.t,
        area: state.area + state.level.d * (event.t - state.t),
      };
    }
    if (event.kind === "book") {
      if (level.d === null) next = noTurn;
      else if (state.first === null)
        next = { ...noTurn, level, first: event.t, t: event.t };
      else if (x)
        next = {
          ...next,
          flow: state.flow + x.executed + Math.abs(x.net),
          pending: 0,
        };
    } else next = { ...next, pending: level.e };
    const span = next.first === null ? 0 : next.t - next.first;
    const average = span ? next.area / span : null;
    const flow = next.flow + next.pending;
    return {
      state: next,
      value: average ? flow / average : null,
      vars: { flow, averageDisplayed: average },
    };
  },
);

type Shock = { pre: number; low: number; t: number } | null;
type Depth = { previous: number | null; shock: Shock };
const calm: Depth = { previous: null, shock: null };

const depthRecovery = streamDemo<Depth>(
  "liquidity/depth-recovery",
  "Time for total bid depth to recover",
  [
    option(
      "s",
      "Shock size",
      0.5,
      0.1,
      0.9,
      0.05,
      "Fractional drop that opens an episode",
      "ratio",
    ),
    option(
      "r",
      "Recovery target",
      0.8,
      0.1,
      1,
      0.05,
      "Share of the lost depth that must return",
      "ratio",
    ),
  ],
  [
    bids(0, [[99, 20]]),
    bids(100, [[99, 6]]),
    bids(300, [[99, 10]]),
    bids(500, [[99, 18]]),
  ],
  [null, null, null, 400],
  () => calm,
  (state, event, p) => {
    if (event.kind === "gap")
      return { state: calm, value: null, vars: { status: "censored by gap" } };
    if (event.kind !== "book") return { state, value: null, vars: {} };
    const d = event.bids.reduce((a, [, q]) => a + q, 0);
    let shock = state.shock;
    let value: number | null = null;
    let rho: number | null = null;
    if (shock) {
      const low = Math.min(shock.low, d);
      rho = (d - low) / (shock.pre - low);
      shock = { ...shock, low };
      if (rho >= p.r) {
        value = event.t - shock.t;
        shock = null;
      }
    } else if (
      state.previous !== null &&
      state.previous > 0 &&
      d <= (1 - p.s) * state.previous
    ) {
      shock = { pre: state.previous, low: d, t: event.t };
    }
    return {
      state: { previous: d, shock },
      value,
      vars: { depth: d, recovered: rho, preShock: shock?.pre ?? null },
    };
  },
);

const spreadRecovery = streamDemo<{ t: number | null; armed: boolean }>(
  "liquidity/spread-recovery",
  "Time for the spread to return to normal",
  [
    option("H", "Stressed spread", 4, 2, 10, 1, "Opens an episode", "ticks"),
    option("L", "Normal spread", 1, 1, 1, 1, "Closes it", "ticks"),
  ],
  [
    bids(0, [[100, 5]]),
    bids(100, [[96, 5]]),
    bids(400, [[98, 5]]),
    bids(900, [[100, 5]]),
  ],
  [null, null, null, 800],
  () => ({ t: null, armed: false }),
  (state, event, p) => {
    if (event.kind === "gap")
      return { state: { t: null, armed: false }, value: null, vars: {} };
    if (event.kind !== "book") return { state, value: null, vars: {} };
    const mid = midOf(event.bids, event.asks);
    const b = best(event.bids, "bid");
    if (mid === null || b === null) return { state, value: null, vars: {} };
    const spread = 2 * (mid - b);
    let { t, armed } = state;
    let value: number | null = null;
    if (spread <= p.L) {
      if (t !== null) value = event.t - t;
      t = null;
      armed = true;
    } else if (t === null && armed && spread >= p.H) t = event.t;
    return {
      state: { t, armed },
      value,
      vars: { spread, stressedSinceMs: t },
    };
  },
);

type Quote = { price: number; size: number };
type Side = {
  v: number;
  d: number;
  quote: Quote | null;
  /** Quote price at the previous scored trade of this side. */
  scored: number | null;
};
type Absorb = { t: number | null; bid: Side; ask: Side };
const flat: Side = { v: 0, d: 0, quote: null, scored: null };
const idle: Absorb = { t: null, bid: flat, ask: flat };

const flowAbsorption = streamDemo<Absorb>(
  "liquidity/flow-absorption-intensity",
  "Flow-absorption intensity at the touch",
  [
    option(
      "variant",
      "Weighting",
      1,
      0,
      1,
      1,
      "0 basiced weights, 1 decayed event mass",
    ),
    option(
      "h",
      "Half-life",
      1,
      0.25,
      10,
      0.25,
      "Volume and depletion memory",
      "s",
    ),
    option(
      "lambda",
      "Refresh weight",
      0,
      0,
      1,
      0.1,
      "Weight of the refresh term",
      "ratio",
    ),
  ],
  [bids(0, [[99, 20]]), buy(1000, 5), buy(1000, 5)],
  [null, 5, 10],
  () => idle,
  (state, event, p) => {
    if (event.kind === "gap") return { state: idle, value: null, vars: {} };
    if (event.kind === "timer") return { state, value: null, vars: {} };
    const dt = state.t === null ? 0 : (event.t - state.t) / 1000;
    const g = 2 ** (-dt / p.h);
    const update = (x: number, input: number) =>
      g * x + (p.variant ? 1 : 1 - g) * input;
    let next: Absorb = { ...state, t: event.t };
    for (const name of ["bid", "ask"] as const) {
      const side = state[name];
      let { quote } = side;
      let depleted = 0;
      if (event.kind === "book") {
        const levels = name === "bid" ? event.bids : event.asks;
        const price = best(levels, name);
        const size = levels.find(([x]) => x === price)?.[1];
        if (price !== null && size !== undefined) {
          if (quote) {
            depleted = Math.max(quote.size - size, 0);
          }
          quote = { price, size };
        } else quote = null;
      }
      const hit =
        event.kind === "trade" && event.side === (name === "ask" ? 1 : -1)
          ? event.qty
          : 0;
      next = {
        ...next,
        [name]: {
          v: update(side.v, hit),
          d: update(side.d, depleted),
          quote,
          scored: side.scored,
        },
      };
    }
    let value: number | null = null;
    let vars: Record<string, number | null> = {
      buyMemory: next.ask.v,
      sellMemory: next.bid.v,
    };
    if (event.kind === "trade" && event.side !== 0) {
      const name = event.side === 1 ? "ask" : "bid";
      const s = next[name];
      const total = next.ask.v + next.bid.v;
      if (s.quote && total) {
        const dominance = Math.abs(next.ask.v - next.bid.v) / total;
        const move = s.scored === null ? 0 : s.quote.price - s.scored;
        const stick = 1 / (1 + Math.abs(move));
        const refresh = s.v / (s.d + 1e-8);
        value = s.v * dominance * stick * (1 + p.lambda * Math.log1p(refresh));
        next = { ...next, [name]: { ...s, scored: s.quote.price } };
        vars = { ...vars, dominance, stickiness: stick, refreshRatio: refresh };
      }
    }
    return { state: next, value, vars };
  },
);

type State = {
  bid: Refill;
  ask: number;
  m: number;
  peak: number;
  t: number | null;
  elapsed: number;
  above: number;
};
const noState: State = {
  bid: noRefill,
  ask: 0,
  m: 0,
  peak: 0,
  t: null,
  elapsed: 0,
  above: 0,
};

const absorptionState = streamDemo<State>(
  "liquidity/absorption-state",
  "Decayed refilled volume at a bid, with persistence and exhaustion",
  [
    priceParam,
    option("h", "Half-life", 1, 0.25, 10, 0.25, "Memory of absorbed size", "s"),
    option(
      "theta",
      "Activity and peak threshold",
      4,
      1,
      20,
      1,
      "State level counted as active",
      "units",
    ),
    option(
      "output",
      "Output",
      0,
      0,
      2,
      1,
      "0 state, 1 persistence, 2 exhaustion",
    ),
  ],
  [
    bids(0, [[99, 10]]),
    sell(1000, 6),
    bids(1000, [[99, 10]]),
    bids(2000, [[99, 10]]),
    sell(2000, 4),
    bids(2000, [[99, 7]]),
  ],
  [0, 0, 6, 3, 3, 4],
  () => noState,
  (state, event, p) => {
    if (event.kind === "gap") return { state: noState, value: null, vars: {} };
    const dt = state.t === null ? 0 : (event.t - state.t) / 1000;
    const above =
      state.above +
      (state.m > p.theta
        ? Math.min(dt, p.h * Math.log2(state.m / p.theta))
        : 0);
    const r = refill(state.bid, event, p.price);
    const m = state.m * 2 ** (-dt / p.h) + r.amount;
    const next: State = {
      ...state,
      bid: r.state,
      m,
      peak: Math.max(state.peak, m),
      t: event.t,
      elapsed: state.elapsed + dt,
      above,
    };
    const persistence = next.elapsed ? next.above / next.elapsed : null;
    const exhaustion = next.peak >= p.theta ? 1 - m / next.peak : null;
    return {
      state: next,
      value: [m, persistence, exhaustion][p.output],
      vars: {
        input: r.amount,
        state: m,
        peak: next.peak,
        persistence,
        exhaustion,
      },
    };
  },
);

const spreadState = streamDemo<{ t: number | null; spread: number; x: number }>(
  "liquidity/spread-state",
  "Time-decayed spread state",
  [
    option(
      "variant",
      "Recursion",
      1,
      0,
      1,
      1,
      "0 basiced, 1 hold the previous quote",
    ),
    option("h", "Half-life", 1, 0.25, 10, 0.25, "Memory half-life", "s"),
  ],
  [bids(0, [[100, 5]]), bids(1000, [[96, 5]]), bids(2000, [[100, 5]])],
  [1, 1, 3],
  () => ({ t: null, spread: 0, x: 0 }),
  (state, event, p) => {
    const none = { t: null, spread: 0, x: 0 };
    if (event.kind === "gap") return { state: none, value: null, vars: {} };
    if (event.kind !== "book") return { state, value: null, vars: {} };
    const mid = midOf(event.bids, event.asks);
    const b = best(event.bids, "bid");
    if (mid === null || b === null)
      return { state: none, value: null, vars: {} };
    const spread = 2 * (mid - b);
    let x = spread;
    if (state.t !== null) {
      const g = 2 ** (-(event.t - state.t) / 1000 / p.h);
      x = g * state.x + (1 - g) * (p.variant ? state.spread : spread);
    }
    return { state: { t: event.t, spread, x }, value: x, vars: { spread } };
  },
);

export const liquidityDemos: Demo[] = [
  provision,
  replenishment,
  retention,
  turnover,
  depthRecovery,
  spreadRecovery,
  flowAbsorption,
  absorptionState,
  spreadState,
];
