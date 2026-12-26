// Pure helpers and parameter specs shared by the information and statistics
// demonstrations. Website demonstration code, not the proposed Rust engine.
import type { ParamSpec } from "../../sampling/types";
import type { Output, Params, SequenceDemo } from "../types";

export const log2 = Math.log2;
export const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
export const mean = (xs: number[]) => sum(xs) / xs.length;

export const none = (why: string): Output => ({
  value: null,
  vars: { undefined_because: why },
});

export const param = (
  key: string,
  symbol: string,
  label: string,
  type: "integer" | "number",
  min: number,
  max: number,
  step: number,
  def: number,
  unit: string,
  meaning: string,
  raising: string,
): ParamSpec => ({
  key,
  symbol,
  label,
  type,
  min,
  max,
  step,
  default: def,
  unit,
  meaning,
  raising,
});

export const windowParam = (def: number, min = 2) =>
  param(
    "window",
    "W",
    "Window",
    "integer",
    min,
    200,
    1,
    def,
    "observations",
    "How many of the newest observations are used.",
    "Smoother, slower to follow change.",
  );

/** Counts of distinct keys, in order of first appearance. */
export function tally(keys: (string | number)[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const k of keys) counts.set(String(k), (counts.get(String(k)) ?? 0) + 1);
  return counts;
}

/** Entropy in bits of non-negative masses; 0 log 0 = 0. */
export function entropyBits(masses: Iterable<number>): number {
  const m = [...masses];
  const total = sum(m);
  let h = 0;
  for (const c of m) if (c > 0) h -= (c / total) * log2(c / total);
  return h === 0 ? 0 : h;
}

/** Interleaved x1, y1, x2, y2, ... ; a trailing unpaired value is ignored. */
export function pairs(input: number[]): [number[], number[]] {
  const n = Math.floor(input.length / 2);
  const x: number[] = [];
  const y: number[] = [];
  for (let i = 0; i < n; i++) {
    x.push(input[2 * i]);
    y.push(input[2 * i + 1]);
  }
  return [x, y];
}

export const sequence = (
  id: string,
  title: string,
  inputLabel: string,
  params: ParamSpec[],
  compute: (
    input: number[],
    params: Params,
  ) => Output & { series?: (number | null)[] },
  example: SequenceDemo["example"],
): SequenceDemo => ({
  kind: "sequence",
  id,
  title,
  inputLabel,
  params,
  compute,
  example,
});
