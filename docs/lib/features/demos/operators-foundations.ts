import type { MarketEvent } from "../../sampling/types";
import type { Demo, Output, StreamDemo } from "../types";

const trade = (t: number, qty: number, side: 1 | -1 | 0): MarketEvent => ({
  kind: "trade",
  t,
  price: 100,
  qty,
  side,
});

type Shared = {
  cvd: number;
  volume: number;
  mean: number | null;
  magnitude: number;
};
const empty: Shared = { cvd: 0, volume: 0, mean: null, magnitude: 0 };

/** One signed-volume node feeding four consumers. */
const dependencies: StreamDemo<Shared> = {
  kind: "stream",
  id: "foundations/computational-dependencies",
  title: "Several features sharing signed volume",
  params: [
    {
      key: "h",
      symbol: "h",
      label: "Half-life of the two EWMA nodes",
      type: "integer",
      min: 1,
      max: 100,
      step: 1,
      default: 1,
      unit: "trades",
      meaning: "Affects only the EWMA nodes and the asymmetry built on them.",
      raising:
        "Smoother asymmetry; cumulative delta and total imbalance do not change.",
    },
  ],
  init: () => empty,
  step(state, event, { h }): { state: Shared } & Output {
    if (event.kind === "gap") return { state: empty, value: null, vars: {} };
    if (event.kind !== "trade") return { state, value: null, vars: {} };
    const q = event.side * event.qty;
    const alpha = 1 - 2 ** (-1 / h);
    const first = state.mean === null;
    const next: Shared = {
      cvd: state.cvd + q,
      volume: state.volume + event.qty,
      mean: first ? q : state.mean! + alpha * (q - state.mean!),
      magnitude: first
        ? Math.abs(q)
        : state.magnitude + alpha * (Math.abs(q) - state.magnitude),
    };
    const asymmetry = next.magnitude ? next.mean! / next.magnitude : null;
    return {
      state: next,
      value: asymmetry,
      vars: {
        signedVolume: q,
        cumulativeDelta: next.cvd,
        totalImbalance: next.cvd / next.volume,
        ewmaSigned: next.mean,
        ewmaMagnitude: next.magnitude,
        asymmetry,
      },
    };
  },
  example: {
    events: [trade(0, 3, 1), trade(1, 1, -1), trade(2, 2, 1), trade(3, 2, 0)],
    params: { h: 1 },
    values: [1, 0.5, 0.75, 0.75],
  },
};

type Clocks = {
  buy: number;
  sell: number;
  filled: number;
  buckets: number;
  imbalance: number | null;
  completedAt: number | null;
};
const start: Clocks = {
  buy: 0,
  sell: 0,
  filled: 0,
  buckets: 0,
  imbalance: null,
  completedAt: null,
};

/** Trades update, volume buckets remember, timer events emit. */
const temporal: StreamDemo<Clocks> = {
  kind: "stream",
  id: "foundations/temporal-semantics",
  title: "Update, memory and emission clocks",
  params: [
    {
      key: "V",
      symbol: "V",
      label: "Bucket volume",
      type: "integer",
      min: 1,
      max: 200,
      step: 1,
      default: 5,
      unit: "quantity",
      meaning:
        "Volume that completes a bucket. The crossing trade is not split.",
      raising: "Fewer completions, older values at each emission.",
    },
  ],
  init: () => start,
  step(state, event, { V }): { state: Clocks } & Output {
    if (event.kind === "gap") return { state: start, value: null, vars: {} };
    if (event.kind === "timer")
      return {
        state,
        value: state.imbalance,
        vars: {
          emittedAt: event.t,
          completedAt: state.completedAt,
          age: state.completedAt === null ? null : event.t - state.completedAt,
        },
      };
    if (event.kind !== "trade") return { state, value: null, vars: {} };
    const next = {
      ...state,
      buy: state.buy + (event.side === 1 ? event.qty : 0),
      sell: state.sell + (event.side === -1 ? event.qty : 0),
      filled: state.filled + event.qty,
    };
    if (next.filled >= V) {
      next.imbalance = (next.buy - next.sell) / next.filled;
      next.completedAt = event.t;
      next.buckets += 1;
      next.buy = next.sell = next.filled = 0;
    }
    return {
      state: next,
      value: null,
      vars: {
        filled: next.filled,
        completedBuckets: next.buckets,
        stateImbalance: next.imbalance,
      },
    };
  },
  example: {
    events: [
      trade(0, 3, 1),
      trade(100, 2, -1),
      { kind: "timer", t: 100 },
      trade(150, 4, 1),
      { kind: "timer", t: 200 },
      trade(200, 1, -1),
      { kind: "timer", t: 300 },
    ],
    params: { V: 5 },
    values: [null, null, 0.2, null, 0.2, null, 0.6],
  },
};

export const foundationDemos: Demo[] = [dependencies, temporal];
