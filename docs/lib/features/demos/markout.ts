import type { MarketEvent, ParamSpec } from "../../sampling/types";
import type { StreamDemo } from "../types";

type Pending = {
  t: number;
  side: number;
  price: number;
  qty: number;
  mid0: number;
};
type Value = (x: Pending, mid: number) => number;

/**
 * Trades waiting for their horizon. A trade matures at the first event
 * strictly later than t + tau, using the mid in force before that event.
 */
export function maturing(
  mid: number | null = null,
  pending: Pending[] = [],
  sum = 0,
  weight = 0,
) {
  return {
    pending,
    weight,
    mean: () => (weight ? sum / weight : null),
    next(e: MarketEvent, tau: number, value: Value, byVolume = false) {
      // A horizon that reaches across a gap is censored.
      if (e.kind === "gap") return maturing(null, [], sum, weight);
      let m = mid,
        s = sum,
        w = weight;
      const keep: Pending[] = [];
      for (const x of pending) {
        if (e.t > x.t + tau && m !== null) {
          const q = byVolume ? x.qty : 1;
          s += q * value(x, m);
          w += q;
        } else keep.push(x);
      }
      if (e.kind === "book" && e.bids.length && e.asks.length)
        m = (e.bids[0][0] + e.asks[0][0]) / 2;
      if (e.kind === "trade" && e.side !== 0 && m !== null)
        keep.push({
          t: e.t,
          side: e.side,
          price: e.price,
          qty: e.qty,
          mid0: m,
        });
      return maturing(m, keep, s, w);
    },
  };
}

export function markoutDemo(
  id: string,
  title: string,
  params: ParamSpec[],
  value: Value,
  example: StreamDemo["example"],
  byVolume = false,
): StreamDemo<ReturnType<typeof maturing>> {
  return {
    id,
    title,
    params,
    example,
    kind: "stream",
    init: () => maturing(),
    step(s, e, p) {
      const state = s.next(e, p.tau, value, byVolume);
      return {
        state,
        value: state.mean(),
        vars: { "matured weight": state.weight, pending: state.pending.length },
      };
    },
  };
}
