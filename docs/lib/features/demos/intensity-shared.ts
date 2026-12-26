// Helpers for the intensity and execution-pattern demonstrations.
import type { MarketEvent, ParamSpec } from "../../sampling/types";
import type { Output, Params, SequenceDemo, StreamDemo } from "../types";

export const LN2 = Math.LN2;

export const param = (
  key: string,
  symbol: string,
  label: string,
  value: number,
  min: number,
  max: number,
  step: number,
  unit: string,
  meaning: string,
  raising: string,
): ParamSpec => ({
  key,
  symbol,
  label,
  type: step % 1 === 0 ? "integer" : "number",
  min,
  max,
  step,
  default: value,
  unit,
  meaning,
  raising,
});

export const halfLife = (unit = "s", value = 1) =>
  param(
    "h",
    "h",
    "Half-life",
    value,
    0.1,
    600,
    0.1,
    unit,
    "Memory of the estimator.",
    "Smoother and slower to react.",
  );

export const trade = (
  t: number,
  qty = 1,
  side: 1 | -1 | 0 = 1,
  price = 100,
): MarketEvent => ({ kind: "trade", t, price, qty, side });

export const timer = (t: number): MarketEvent => ({ kind: "timer", t });

/** Survival factor of an exponential memory over dtMs milliseconds. */
export const decay = (dtMs: number, halfLifeSeconds: number) =>
  Math.exp((-LN2 * dtMs) / 1000 / halfLifeSeconds);

/** A stream demonstration that restarts from init after a feed gap. */
export function stream<S>(
  demo: Omit<StreamDemo<S>, "kind" | "step"> & {
    step(state: S, event: MarketEvent, params: Params): { state: S } & Output;
  },
): StreamDemo<S> {
  return {
    ...demo,
    kind: "stream",
    step(state, event, params) {
      if (event.kind === "gap")
        return { state: demo.init(params), value: null, vars: {} };
      return demo.step(state, event, params);
    },
  };
}

export const sequence = (demo: Omit<SequenceDemo, "kind">): SequenceDemo => ({
  ...demo,
  kind: "sequence",
});

export const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

/** Normalized entropy inputs: natural-log entropy of non-negative weights. */
export function entropy(weights: number[]): number | null {
  const total = sum(weights);
  if (!(total > 0)) return null;
  return weights.reduce(
    (h, w) => (w > 0 ? h - (w / total) * Math.log(w / total) : h),
    0,
  );
}
