import type { MarketEvent, Operator, ParamSpec } from "../types";

// Price-movement bars use trade prices only, in integer ticks. Books, timers
// and venue B return `include: false`.

type Trade = Extract<MarketEvent, { kind: "trade" }>;

const isTrade = (event: MarketEvent): event is Trade =>
  event.kind === "trade" && event.venue !== "B";

/** An example tape: one trade of size 1 every 100 ms. */
const tape = (...prices: number[]): Trade[] =>
  prices.map((price, i) => ({
    kind: "trade",
    t: i * 100,
    price,
    qty: 1,
    side: 1,
  }));

const threshold = (
  key: string,
  symbol: string,
  label: string,
  value: number,
  meaning: string,
): ParamSpec => ({
  key,
  symbol,
  label,
  type: "integer",
  min: 1,
  max: 1_000_000,
  step: 1,
  default: value,
  unit: "price ticks",
  meaning,
  raising: "Fewer bars; smaller price movements are ignored",
});

type RangeState = { high: number | null; low: number | null };

const spread = (state: RangeState) =>
  state.high === null ? 0 : state.high - state.low!;

const range: Operator<RangeState> = {
  id: "range",
  name: "Range bars",
  category: "Price movement",
  summary: "The bar's high minus low reaches a fixed number of ticks.",
  inputs: ["trades"],
  provenance: "Established methodology",
  docs: "/features/sampling/range-bars/",
  statistic: "high − low (ticks)",
  params: [
    threshold("range", "R", "Price range", 5, "High minus low that closes"),
  ],
  init: () => ({ high: null, low: null }),
  step(state, event, p) {
    if (!isTrade(event))
      return { value: spread(state), threshold: p.range, include: false };
    state.high = Math.max(state.high ?? event.price, event.price);
    state.low = Math.min(state.low ?? event.price, event.price);
    const value = spread(state);
    return {
      value,
      threshold: p.range,
      close: value >= p.range ? "price range reached" : undefined,
      detail: { high: state.high, low: state.low },
    };
  },
  reset(state) {
    state.high = state.low = null;
  },
  invalidate(state) {
    state.high = state.low = null;
  },
  example: {
    events: tape(100, 101, 99, 102, 102, 103, 101, 100, 107, 106),
    params: { range: 3 },
    closes: [3, 7],
  },
};

type Extreme = { price: number; seq: number; t: number };

type DirectionalState = {
  /** 0 until the first directional change is confirmed. */
  mode: 1 | -1 | 0;
  /** Running extremum of the current trend. In mode 0, both are tracked. */
  high: Extreme | null;
  low: Extreme | null;
  value: number | null;
};

const directional: Operator<DirectionalState> = {
  id: "directional-change",
  name: "Directional-change bars",
  category: "Price movement",
  summary: "Price reverses by a fixed amount from the running extremum.",
  inputs: ["trades"],
  provenance: "Literature-based adaptation",
  docs: "/features/sampling/directional-change-bars/",
  statistic: "reversal from the extremum (ticks)",
  params: [
    threshold(
      "reversal",
      "δ",
      "Reversal size",
      4,
      "Counter-trend movement that confirms a directional change",
    ),
  ],
  init: () => ({ mode: 0, high: null, low: null, value: null }),
  step(state, event, p, market) {
    const delta = p.reversal;
    if (!isTrade(event))
      return { value: state.value, threshold: delta, include: false };
    const now = { price: event.price, seq: market.seq, t: event.t };
    // Strict comparisons: a repeated extreme price keeps the earliest time.
    if (state.mode >= 0 && (!state.high || now.price > state.high.price))
      state.high = now;
    if (state.mode <= 0 && (!state.low || now.price < state.low.price))
      state.low = now;
    const fall = state.mode >= 0 ? state.high!.price - now.price : 0;
    const rise = state.mode <= 0 ? now.price - state.low!.price : 0;
    state.value = Math.max(fall, rise);
    const turn = rise >= delta ? 1 : fall >= delta ? -1 : 0;
    const trend =
      state.mode === 1 ? "up" : state.mode === -1 ? "down" : "unknown";
    const detail: Record<string, number | string> = { trend };
    if (state.high) detail.high = state.high.price;
    if (state.low) detail.low = state.low.price;
    if (!turn) return { value: state.value, threshold: delta, detail };
    // The extremum is only now known to have been a turning point.
    const extremum = turn === 1 ? state.low! : state.high!;
    detail["extremum price"] = extremum.price;
    detail["extremum event"] = extremum.seq;
    detail["extremum time"] = extremum.t;
    detail["confirmed at"] = event.t;
    state.mode = turn;
    state.high = turn === 1 ? now : null;
    state.low = turn === -1 ? now : null;
    return {
      value: state.value,
      threshold: delta,
      close: turn === 1 ? "upturn confirmed" : "downturn confirmed",
      detail,
    };
  },
  // Trend and extremum are continuous: closing a bar must not clear them.
  reset() {},
  invalidate(state) {
    state.mode = 0;
    state.high = state.low = state.value = null;
  },
  example: {
    events: tape(100, 102, 101, 103, 105, 104, 106, 104, 103, 101, 103, 105),
    params: { reversal: 3 },
    closes: [3, 8, 11],
  },
};

type CusumState = {
  previous: number | null;
  up: number;
  down: number;
  value: number | null;
};

const cusum: Operator<CusumState> = {
  id: "cusum",
  name: "CUSUM event bars",
  category: "Price movement",
  summary: "Bars between events of a symmetric CUSUM filter on price changes.",
  inputs: ["trades"],
  provenance: "Literature-based adaptation",
  docs: "/features/sampling/cusum-bars/",
  statistic: "dominant cumulative sum (ticks)",
  params: [
    threshold(
      "threshold",
      "h",
      "Filter threshold",
      5,
      "Size of either cumulative sum that signals an event",
    ),
  ],
  init: () => ({ previous: null, up: 0, down: 0, value: null }),
  step(state, event, p) {
    const h = p.threshold;
    if (!isTrade(event))
      return { value: state.value, threshold: h, include: false };
    if (state.previous === null) {
      state.previous = event.price;
      return { value: null, threshold: h, detail: { change: "none" } };
    }
    const change = event.price - state.previous;
    state.previous = event.price;
    state.up = Math.max(0, state.up + change);
    state.down = Math.min(0, state.down + change);
    state.value = state.up >= -state.down ? state.up : state.down;
    const detail = { change, "S+": state.up, "S-": state.down };
    // At most one side can reach h on a given event.
    let close: string | undefined;
    if (state.up >= h) {
      close = "CUSUM up event";
      state.up = 0;
    } else if (state.down <= -h) {
      close = "CUSUM down event";
      state.down = 0;
    }
    return { value: state.value, threshold: h, close, detail };
  },
  // The filter is continuous. The signalling side is zeroed in step; with equal
  // thresholds the other side is already zero at that point.
  reset() {},
  invalidate(state) {
    state.previous = state.value = null;
    state.up = state.down = 0;
  },
  example: {
    events: tape(100, 101, 100, 102, 103, 102, 103, 101, 100, 100, 104),
    params: { threshold: 3 },
    closes: [4, 8, 10],
  },
};

export const price: Operator[] = [range, directional, cusum];
