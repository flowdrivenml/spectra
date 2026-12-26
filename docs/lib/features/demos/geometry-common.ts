// Shared helpers for the clock, geometry, cross-market and derivatives demonstrations.
import type { ParamSpec } from "../../sampling/types";
import type { Output, Params, SequenceDemo } from "../types";

export const param = (
  key: string,
  symbol: string,
  label: string,
  value: number,
  [min, max, step]: [number, number, number],
  unit: string,
  meaning: string,
  raising: string,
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

type Result = Output & { series?: (number | null)[] };

export const none = (note = "undefined"): Result => ({
  value: null,
  vars: { reason: note },
});

export const sum = (x: number[]) => x.reduce((a, b) => a + b, 0);
export const mean = (x: number[]) => sum(x) / x.length;
export const show = (x: number[]) =>
  x.map((v) => Math.round(v * 1e4) / 1e4).join(", ");

/** Split an input into `n` equally long parts, or null if it cannot be done. */
export function parts(input: number[], n: number): number[][] | null {
  if (!input.length || input.length % n || !input.every(Number.isFinite))
    return null;
  const size = input.length / n;
  return Array.from({ length: n }, (_, i) =>
    input.slice(i * size, (i + 1) * size),
  );
}

export function sequence(
  id: string,
  title: string,
  inputLabel: string,
  params: ParamSpec[],
  compute: (input: number[], params: Params) => Result,
  example: { input: number[]; params?: Params; value: number | null },
): SequenceDemo {
  return {
    kind: "sequence",
    id,
    title,
    inputLabel,
    params,
    compute,
    example: { params: {}, ...example },
  };
}
