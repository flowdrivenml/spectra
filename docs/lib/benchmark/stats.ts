/** Pure statistics behind the measurement pages. */

/** Nearest-rank percentile: the smallest value with at least q of the sample at or below it. */
export function percentile(values: readonly number[], q: number) {
  if (!values.length) throw Error("percentile of an empty sample");
  if (!(q > 0 && q <= 1)) throw Error("q must be in (0, 1]");
  const sorted = [...values].sort((a, b) => a - b);
  // The small offset keeps 0.999 * 1000 from rounding up to rank 1000.
  return sorted[Math.max(0, Math.ceil(q * sorted.length - 1e-9) - 1)];
}

export const mean = (values: readonly number[]) =>
  values.reduce((a, b) => a + b, 0) / values.length;

/** S_p = T_1 / T_p */
export const speedup = (t1: number, tp: number) => t1 / tp;

/** E_p = S_p / p */
export const efficiency = (s: number, p: number) => s / p;

/** Amdahl: a fraction f of the run time is made s times faster. */
export const amdahl = (f: number, s: number) => 1 / (1 - f + f / s);

/**
 * Speedup seen at each enclosing level when the innermost operation becomes
 * s times faster. shares[i] is the fraction of level i + 1 spent in level i.
 */
export function nested(s: number, shares: readonly number[]) {
  const out = [s];
  for (const share of shares) out.push(amdahl(share, out[out.length - 1]));
  return out;
}

export type Tolerance = { abs: number; rel: number };

/** |x - y| <= abs + rel * max(|x|, |y|). NaN matches only NaN, infinity only itself. */
export function withinTolerance(x: number, y: number, t: Tolerance) {
  if (Number.isNaN(x) || Number.isNaN(y))
    return Number.isNaN(x) && Number.isNaN(y);
  if (!Number.isFinite(x) || !Number.isFinite(y)) return x === y;
  return Math.abs(x - y) <= t.abs + t.rel * Math.max(Math.abs(x), Math.abs(y));
}

/** Mean time in an M/M/1 queue, in multiples of the mean service time. */
export const mm1Sojourn = (utilization: number) => 1 / (1 - utilization);
