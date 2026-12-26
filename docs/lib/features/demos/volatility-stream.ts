// Event-driven EWMA variance of trade log returns, in three forms.
import type { MarketEvent } from "../../sampling/types";
import type { Params, StreamDemo } from "../types";

type State = {
  price: number | null;
  t: number;
  /** Modes 0 and 1: bp². Mode 2: decayed sum of squared returns, bp². */
  s: number | null;
};

const trade = (t: number, price: number): MarketEvent => ({
  kind: "trade",
  t,
  price,
  qty: 1,
  side: 0,
});

export function ewmaDemo(
  slug: string,
  title: string,
  root: boolean,
): StreamDemo<State> {
  const read = (s: number | null, p: Params) => {
    if (s === null) return null;
    const v = p.mode === 2 ? (s * Math.LN2 * 1000) / p.h : s;
    return root ? Math.sqrt(v) : v;
  };
  const prices = [1000, 1001, 1000, 1000];
  const times = [0, 1000, 1000, 3000];
  const r2 = (Math.log(1.001) * 1e4) ** 2;
  const variances = [null, r2, r2, r2 / 4];
  return {
    kind: "stream",
    id: `volatility/${slug}`,
    title,
    params: [
      {
        key: "mode",
        symbol: "mode",
        label: "Form (0 draft, 1 event count, 2 rate)",
        type: "integer",
        min: 0,
        max: 2,
        step: 1,
        default: 0,
        unit: "code",
        meaning:
          "0 time-weighted smoothing of r², 1 event-count half-life, 2 decayed sum of r² per second",
        raising: "Selects a different estimator, with different units for 2",
      },
      {
        key: "h",
        symbol: "h",
        label: "Half-life in time (modes 0 and 2)",
        type: "number",
        min: 1,
        max: 3_600_000,
        step: 1,
        default: 1000,
        unit: "ms",
        meaning: "Time for an old weight to halve",
        raising: "Slower, smoother estimate",
      },
      {
        key: "n",
        symbol: "h_n",
        label: "Half-life in returns (mode 1)",
        type: "number",
        min: 1,
        max: 100000,
        step: 1,
        default: 1,
        unit: "returns",
        meaning: "Number of returns for an old weight to halve",
        raising: "Slower, smoother estimate",
      },
    ],
    init: () => ({ price: null, t: 0, s: null }),
    step(state, event, p) {
      let next = state;
      let r: number | null = null;
      let alpha: number | null = null;
      if (event.kind === "gap") next = { ...state, price: null };
      if (event.kind === "trade" && event.price > 0) {
        let s = state.s;
        if (state.price !== null) {
          r = Math.log(event.price / state.price) * 1e4;
          const dt = event.t - state.t;
          if (p.mode === 2) {
            s = (s ?? 0) * 2 ** (-dt / p.h) + r * r;
          } else {
            alpha = 1 - 2 ** (p.mode === 1 ? -1 / p.n : -dt / p.h);
            s = s === null ? r * r : (1 - alpha) * s + alpha * r * r;
          }
        }
        next = { price: event.price, t: event.t, s };
      }
      return {
        state: next,
        value: read(next.s, p),
        vars: { r, alpha, stored: next.s },
      };
    },
    example: {
      events: times.map((t, i) => trade(t, prices[i])),
      params: { mode: 0, h: 1000, n: 1 },
      values: variances.map((v) =>
        v === null ? null : root ? Math.sqrt(v) : v,
      ),
    },
  };
}
