// Statistical-diagnostic demonstrations.
import type { MarketEvent } from "../../sampling/types";
import type { Demo, StreamDemo } from "../types";
import {
  mean,
  none,
  pairs,
  param,
  sequence,
  sum,
  windowParam,
} from "./information-shared";

const F = "statistics/";

export const central = (x: number[], k: number) => {
  const m = mean(x);
  return sum(x.map((v) => (v - m) ** k)) / x.length;
};

export function covariance(x: number[], y: number[], ddof: number) {
  const mx = mean(x);
  const my = mean(y);
  return sum(x.map((v, i) => (v - mx) * (y[i] - my))) / (x.length - ddof);
}

/** Sample autocorrelation with the common denominator, so |r| <= 1. */
export function acf(x: number[], lag: number): number | null {
  const m = mean(x);
  const d = sum(x.map((v) => (v - m) ** 2));
  if (!(d > 0) || lag >= x.length) return null;
  let n = 0;
  for (let t = lag; t < x.length; t++) n += (x[t] - m) * (x[t - lag] - m);
  return n / d;
}

/** Durbin-Levinson recursion on the sample autocorrelations. */
export function pacf(x: number[], lag: number): number[] | null {
  const r: number[] = [1];
  for (let k = 1; k <= lag; k++) {
    const v = acf(x, k);
    if (v === null) return null;
    r.push(v);
  }
  let phi: number[] = [];
  const out: number[] = [];
  for (let k = 1; k <= lag; k++) {
    let num = r[k];
    let den = 1;
    for (let j = 1; j < k; j++) {
      num -= phi[j - 1] * r[k - j];
      den -= phi[j - 1] * r[j];
    }
    if (!(den > 1e-12)) return null;
    const last = num / den;
    phi = [...phi.map((p, j) => p - last * phi[k - 2 - j]), last];
    out.push(last);
  }
  return out;
}

export function median(x: number[]) {
  return quantile(x, 0.5);
}

/** Hyndman-Fan type 7: linear interpolation at (n - 1) q. */
export function quantile(x: number[], q: number) {
  const s = [...x].sort((a, b) => a - b);
  const h = (s.length - 1) * q;
  const i = Math.floor(h);
  return i + 1 < s.length ? s[i] + (h - i) * (s[i + 1] - s[i]) : s[i];
}

/** Mid-rank of `value` among the reference values, in [0, 1]. */
export function midRank(reference: number[], value: number) {
  const below = reference.filter((v) => v < value).length;
  const equal = reference.filter((v) => v === value).length;
  return (below + equal / 2) / reference.length;
}

const last = (x: number[], w: number) => x.slice(-w);
/** The newest value and the W values before it. */
const againstPast = (x: number[], w: number) =>
  x.length < w + 1 ? null : { now: x[x.length - 1], past: x.slice(-w - 1, -1) };

export function runsCounts(signs: number[]) {
  const n1 = signs.filter((s) => s > 0).length;
  const n2 = signs.filter((s) => s < 0).length;
  const s = signs.filter((v) => v !== 0);
  let changes = 0;
  for (let i = 1; i < s.length; i++) if (s[i] > 0 !== s[i - 1] > 0) changes++;
  return { n1, n2, n: n1 + n2, runs: s.length ? changes + 1 : 0 };
}

/** Wald-Wolfowitz conditional mean and variance; masses may be fractional. */
export function runsMoments(n1: number, n2: number) {
  const n = n1 + n2;
  if (!(n > 1) || !(n1 > 0) || !(n2 > 0)) return null;
  const a = 2 * n1 * n2;
  const variance = (a * (a - n)) / (n * n * (n - 1));
  return { expected: a / n + 1, variance };
}

export type RunsState = {
  previous: number;
  n1: number;
  n2: number;
  changes: number;
};
const empty: RunsState = { previous: 0, n1: 0, n2: 0, changes: 0 };

const ewmaRuns: StreamDemo<RunsState> = {
  kind: "stream",
  id: F + "ewma-runs-z",
  title: "Exponentially weighted runs score of trade direction",
  params: [
    param(
      "halfLife",
      "h",
      "Half-life",
      "number",
      0.5,
      2000,
      0.5,
      50,
      "trades",
      "Trades after which an observation's weight halves.",
      "Longer memory: total mass tends to 1 / (1 - 2^(-1/h)).",
    ),
    param(
      "minMass",
      "n_min",
      "Minimum side mass",
      "number",
      0,
      1000,
      0.5,
      5,
      "weighted trades",
      "Both buy and sell mass must reach this before a score is emitted.",
      "Longer warm-up; unreachable if above half the total mass limit.",
    ),
    param(
      "calibrate",
      "c",
      "Variance calibration",
      "integer",
      0,
      1,
      1,
      1,
      "flag",
      "0: the basic form's classical variance. 1: divided by 2 - alpha.",
      "With 1 the score has unit spread for independent balanced signs.",
    ),
  ],
  init: () => empty,
  step(state, event, params) {
    let next = state;
    if (event.kind === "gap") next = empty;
    else if (event.kind === "trade" && event.side !== 0) {
      const keep = 2 ** (-1 / params.halfLife);
      next = {
        previous: event.side,
        n1: keep * state.n1 + (event.side > 0 ? 1 : 0),
        n2: keep * state.n2 + (event.side < 0 ? 1 : 0),
        changes:
          keep * state.changes +
          (state.previous !== 0 && state.previous !== event.side ? 1 : 0),
      };
    }
    const { n1, n2, changes } = next;
    const m = runsMoments(n1, n2);
    const alpha = 1 - 2 ** (-1 / params.halfLife);
    let value: number | null = null;
    const variance = m ? m.variance / (params.calibrate ? 2 - alpha : 1) : null;
    if (
      m &&
      variance !== null &&
      variance > 0 &&
      Math.min(n1, n2) >= params.minMass
    )
      value = (changes + 1 - m.expected) / Math.sqrt(variance);
    return {
      state: next,
      value,
      vars: {
        n1,
        n2,
        runs: changes + 1,
        expected: m?.expected ?? null,
        variance,
      },
    };
  },
  example: {
    events: [1, 1, 1, -1, -1, -1].map((side, t): MarketEvent => ({
      kind: "trade",
      t,
      price: 100,
      qty: 1,
      side: side as 1 | -1,
    })),
    params: { halfLife: 4, minMass: 0, calibrate: 1 },
    values: [
      null,
      null,
      null,
      -1.0255292968452472,
      -1.7679984106569162,
      -2.1661947001545223,
    ],
  },
};

const lagParam = param(
  "lag",
  "k",
  "Lag",
  "integer",
  1,
  20,
  1,
  1,
  "observations",
  "Distance between the compared values.",
  "Looks further back.",
);
const ddofParam = param(
  "ddof",
  "d",
  "Degrees of freedom removed",
  "integer",
  0,
  1,
  1,
  1,
  "flag",
  "0 divides by W, 1 by W - 1.",
  "1 removes the bias of the variance under independent sampling.",
);

export const statisticsDemos: Demo[] = [
  sequence(
    F + "rolling-mean",
    "Rolling mean",
    "Values in time order",
    [windowParam(3, 1)],
    (input, p) => {
      if (input.length < p.window) return none("window not full");
      const w = last(input, p.window);
      return { value: mean(w), vars: { sum: sum(w) } };
    },
    { input: [9, 2, 4, 9], params: { window: 3 }, value: 5 },
  ),
  sequence(
    F + "rolling-variance",
    "Rolling variance",
    "Values in time order",
    [windowParam(3), ddofParam],
    (input, p) => {
      if (input.length < p.window) return none("window not full");
      const w = last(input, p.window);
      const s = central(w, 2) * w.length;
      return {
        value: s / (p.window - p.ddof),
        vars: { mean: mean(w), sum_of_squares: s },
      };
    },
    { input: [2, 4, 9], params: { window: 3, ddof: 1 }, value: 13 },
  ),
  sequence(
    F + "rolling-covariance",
    "Rolling covariance",
    "Interleaved pairs x1, y1, x2, y2, ...",
    [windowParam(3), ddofParam],
    (input, p) => {
      const [x, y] = pairs(input);
      if (x.length < p.window) return none("window not full");
      const a = last(x, p.window);
      const b = last(y, p.window);
      return {
        value: covariance(a, b, p.ddof),
        vars: { mean_x: mean(a), mean_y: mean(b) },
      };
    },
    { input: [1, 2, 2, 3, 3, 7], params: { window: 3, ddof: 1 }, value: 2.5 },
  ),
  sequence(
    F + "rolling-correlation",
    "Rolling Pearson correlation",
    "Interleaved pairs x1, y1, x2, y2, ...",
    [windowParam(3)],
    (input, p) => {
      const [x, y] = pairs(input);
      if (x.length < p.window) return none("window not full");
      const a = last(x, p.window);
      const b = last(y, p.window);
      const vx = central(a, 2);
      const vy = central(b, 2);
      if (!(vx > 0 && vy > 0)) return none("a series is constant");
      const r = covariance(a, b, 0) / Math.sqrt(vx * vy);
      return {
        value: Math.max(-1, Math.min(1, r)),
        vars: { cov: covariance(a, b, 0), var_x: vx, var_y: vy },
      };
    },
    {
      input: [1, 2, 2, 3, 3, 7],
      params: { window: 3 },
      value: 0.9449111825230679,
    },
  ),
  sequence(
    F + "autocorrelation",
    "Sample autocorrelation",
    "Values in time order",
    [lagParam],
    (input, p) => {
      const r = input.length ? acf(input, p.lag) : null;
      if (r === null) return none("constant series or lag too long");
      return { value: r, vars: { n: input.length, mean: mean(input) } };
    },
    { input: [1, 2, 3, 4, 5], params: { lag: 1 }, value: 0.4 },
  ),
  sequence(
    F + "partial-autocorrelation",
    "Partial autocorrelation",
    "Values in time order",
    [lagParam],
    (input, p) => {
      const r = input.length > p.lag ? pacf(input, p.lag) : null;
      if (!r) return none("constant series, short series or singular step");
      return {
        value: r[p.lag - 1],
        vars: { r1: acf(input, 1) },
        series: r,
      };
    },
    {
      input: [1, 2, 3, 4, 5],
      params: { lag: 2 },
      value: -0.3095238095238095,
    },
  ),
  sequence(
    F + "skewness",
    "Skewness",
    "Values",
    [],
    (input) => {
      const n = input.length;
      const m2 = n ? central(input, 2) : 0;
      if (n < 3 || !(m2 > 0))
        return none("needs three values that are not all equal");
      const g1 = central(input, 3) / m2 ** 1.5;
      return {
        value: g1,
        vars: { m2, G1_adjusted: (g1 * Math.sqrt(n * (n - 1))) / (n - 2) },
      };
    },
    { input: [1, 1, 1, 5], params: {}, value: 1.1547005383792515 },
  ),
  sequence(
    F + "kurtosis",
    "Excess kurtosis",
    "Values",
    [],
    (input) => {
      const n = input.length;
      const m2 = n ? central(input, 2) : 0;
      if (n < 4 || !(m2 > 0))
        return none("needs four values that are not all equal");
      const g2 = central(input, 4) / m2 ** 2 - 3;
      return {
        value: g2,
        vars: {
          m2,
          G2_adjusted: (((n + 1) * g2 + 6) * (n - 1)) / ((n - 2) * (n - 3)),
        },
      };
    },
    { input: [1, 1, 5, 5], params: {}, value: -2 },
  ),
  sequence(
    F + "median-absolute-deviation",
    "Median absolute deviation",
    "Values",
    [],
    (input) => {
      if (!input.length) return none("no values");
      const m = median(input);
      const mad = median(input.map((v) => Math.abs(v - m)));
      return {
        value: mad,
        vars: { median: m, normal_consistent: 1.4826 * mad },
      };
    },
    { input: [1, 2, 3, 4, 100], params: {}, value: 1 },
  ),
  sequence(
    F + "rolling-quantiles",
    "Rolling quantile",
    "Values in time order",
    [
      windowParam(5, 1),
      param(
        "q",
        "q",
        "Probability",
        "number",
        0,
        1,
        0.05,
        0.5,
        "fraction",
        "Which quantile to report.",
        "A larger order statistic.",
      ),
    ],
    (input, p) => {
      if (input.length < p.window) return none("window not full");
      const w = last(input, p.window);
      return {
        value: quantile(w, p.q),
        vars: { sorted: [...w].sort((a, b) => a - b).join(" ") },
      };
    },
    { input: [7, 1, 3, 9, 5], params: { window: 5, q: 0.9 }, value: 8.2 },
  ),
  sequence(
    F + "quantile-rank",
    "Mid-rank against the previous window",
    "Values in time order",
    [windowParam(4, 1)],
    (input, p) => {
      const a = againstPast(input, p.window);
      if (!a) return none("needs W earlier values");
      return {
        value: midRank(a.past, a.now),
        vars: { current: a.now, reference: a.past.join(" ") },
      };
    },
    { input: [1, 3, 3, 8, 3], params: { window: 4 }, value: 0.5 },
  ),
  sequence(
    F + "z-score",
    "Z-score against the previous window",
    "Values in time order",
    [windowParam(3), ddofParam],
    (input, p) => {
      const a = againstPast(input, p.window);
      if (!a) return none("needs W earlier values");
      const s = Math.sqrt(
        (central(a.past, 2) * p.window) / (p.window - p.ddof),
      );
      if (!(s > 0)) return none("reference window is constant");
      return {
        value: (a.now - mean(a.past)) / s,
        vars: { mean: mean(a.past), sd: s },
      };
    },
    { input: [2, 4, 6, 10], params: { window: 3, ddof: 1 }, value: 3 },
  ),
  sequence(
    F + "robust-z-score",
    "Robust z-score against the previous window",
    "Values in time order",
    [windowParam(5)],
    (input, p) => {
      const a = againstPast(input, p.window);
      if (!a) return none("needs W earlier values");
      const m = median(a.past);
      const mad = median(a.past.map((v) => Math.abs(v - m)));
      if (!(mad > 0)) return none("MAD is zero");
      return {
        value: (a.now - m) / (1.4826 * mad),
        vars: { median: m, MAD: mad },
      };
    },
    {
      input: [1, 2, 3, 4, 100, 6],
      params: { window: 5 },
      value: 2.023472278429786,
    },
  ),
  sequence(
    F + "runs-test",
    "Wald-Wolfowitz runs test",
    "Signs (+1 or -1) in time order",
    [],
    (input) => {
      const c = runsCounts(input);
      const m = runsMoments(c.n1, c.n2);
      if (!m || !(m.variance > 0)) return none("variance is zero or undefined");
      return {
        value: (c.runs - m.expected) / Math.sqrt(m.variance),
        vars: { ...c, expected: m.expected, variance: m.variance },
      };
    },
    {
      input: [1, 1, 1, -1, -1, -1],
      params: {},
      value: -1.8257418583505536,
    },
  ),
  ewmaRuns,
  sequence(
    F + "sign-persistence",
    "Sign persistence",
    "Signs (+1 or -1) in time order",
    [],
    (input) => {
      const s = input.filter((v) => v !== 0).map(Math.sign);
      if (s.length < 2) return none("needs two signs");
      const same = s.slice(1).filter((v, i) => v === s[i]).length;
      const value = same / (s.length - 1);
      return {
        value,
        vars: {
          pairs: s.length - 1,
          mean_product: 2 * value - 1,
          runs: s.length - same,
        },
      };
    },
    { input: [1, 1, 1, -1, -1], params: {}, value: 0.75 },
  ),
  sequence(
    F + "distributional-divergence",
    "Distances between two count vectors",
    "Counts for P, then the same number of counts for Q",
    [],
    (input) => {
      const k = Math.floor(input.length / 2);
      const a = input.slice(0, k);
      const b = input.slice(k, 2 * k);
      if (k < 2 || input.some((v) => v < 0) || !(sum(a) > 0 && sum(b) > 0))
        return none("needs two non-empty count vectors");
      const p = a.map((v) => v / sum(a));
      const q = b.map((v) => v / sum(b));
      let cp = 0;
      let cq = 0;
      let ks = 0;
      p.forEach((v, i) => {
        cp += v;
        cq += q[i];
        ks = Math.max(ks, Math.abs(cp - cq));
      });
      const bc = sum(p.map((v, i) => Math.sqrt(v * q[i])));
      return {
        value: sum(p.map((v, i) => Math.abs(v - q[i]))) / 2,
        vars: {
          hellinger: Math.sqrt(Math.max(0, 1 - bc)),
          kolmogorov_smirnov: ks,
        },
      };
    },
    { input: [2, 1, 1, 1, 1, 2], params: {}, value: 0.25 },
  ),
  sequence(
    F + "statistical-surprise",
    "Surprisal of the newest symbol",
    "Symbol codes in time order",
    [
      param(
        "alphabet",
        "K",
        "Alphabet size",
        "integer",
        2,
        64,
        1,
        2,
        "symbols",
        "Number of symbols that could occur.",
        "Each symbol gets less prior probability.",
      ),
      param(
        "kappa",
        "κ",
        "Pseudo-count",
        "number",
        0.1,
        10,
        0.1,
        0.5,
        "counts",
        "Added to every symbol before normalizing.",
        "Predictions stay closer to uniform.",
      ),
    ],
    (input, p) => {
      if (!input.length) return none("no observation");
      if (new Set(input).size > p.alphabet)
        return none("more distinct symbols than the declared alphabet");
      const now = input[input.length - 1];
      const past = input.slice(0, -1);
      const count = past.filter((v) => v === now).length;
      const prob = (count + p.kappa) / (past.length + p.alphabet * p.kappa);
      return {
        value: -Math.log2(prob),
        vars: { earlier_count: count, earlier_total: past.length, prob },
      };
    },
    {
      input: [1, 1, 1, 0],
      params: { alphabet: 2, kappa: 0.5 },
      value: 3,
    },
  ),
];
