import type { MarketEvent, ParamSpec } from "../../sampling/types";
import type { Demo, Output, Params, SequenceDemo, StreamDemo } from "../types";
import { foundationDemos } from "./operators-foundations";

type Result = {
  value: number | null;
  vars: Record<string, number | string | null>;
};

const p = (
  key: string,
  symbol: string,
  label: string,
  [min, max, step, def]: [number, number, number, number],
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
  default: def,
  unit,
  meaning,
  raising,
});
const window = (def: number) =>
  p(
    "W",
    "W",
    "Window length",
    [1, 50, 1, def],
    "observations",
    "Number of latest observations used.",
    "Smoother and slower to react.",
  );

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
const last = (xs: number[]) => (xs.length ? xs[xs.length - 1] : null);
const pairs = (xs: number[]) =>
  Array.from(
    { length: Math.floor(xs.length / 2) },
    (_, i) => [xs[2 * i], xs[2 * i + 1]] as [number, number],
  );
const none: Result = { value: null, vars: {} };

/**
 * A sequence demonstration whose series is the calculation applied to every
 * prefix, so the plotted values can never depend on later input.
 * size is 2 for inputs read as (x, y) pairs.
 */
function seq(
  slug: string,
  title: string,
  inputLabel: string,
  params: ParamSpec[],
  example: SequenceDemo["example"],
  f: (xs: number[], params: Params) => Result,
  size = 1,
): SequenceDemo {
  return {
    kind: "sequence",
    id: "operators/" + slug,
    title,
    inputLabel,
    params,
    example,
    compute(input, params) {
      const series = Array.from(
        { length: Math.floor(input.length / size) },
        (_, i) => f(input.slice(0, (i + 1) * size), params).value,
      );
      return { ...f(input, params), series };
    },
  };
}

const sorted = (xs: number[]) => [...xs].sort((a, b) => a - b);

function moments(xs: number[], ddof: number) {
  const n = xs.length;
  const mean = sum(xs) / n;
  const m2 = sum(xs.map((x) => (x - mean) ** 2));
  return { n, mean, m2, variance: n > ddof ? m2 / (n - ddof) : null };
}

/** Sums of squares and cross products about the means. */
function cross(xy: [number, number][]) {
  const n = xy.length;
  const mx = sum(xy.map(([x]) => x)) / n;
  const my = sum(xy.map(([, y]) => y)) / n;
  return {
    n,
    mx,
    my,
    sxx: sum(xy.map(([x]) => (x - mx) ** 2)),
    syy: sum(xy.map(([, y]) => (y - my) ** 2)),
    sxy: sum(xy.map(([x, y]) => (x - mx) * (y - my))),
  };
}

const sequences: SequenceDemo[] = [
  seq(
    "sum",
    "Sum of aligned inputs",
    "Pairs x, y",
    [],
    { input: [2, 3, 5, -1, 4, 4], params: {}, value: 8 },
    (xs) => {
      const at = last(pairs(xs) as never) as [number, number] | null;
      return at ? { value: at[0] + at[1], vars: { x: at[0], y: at[1] } } : none;
    },
    2,
  ),
  seq(
    "difference",
    "Difference of aligned inputs",
    "Pairs x, y",
    [],
    { input: [10, 7, 6, 9, 12, 4], params: {}, value: 8 },
    (xs) => {
      const all = pairs(xs);
      if (!all.length) return none;
      const [x, y] = all[all.length - 1];
      return { value: x - y, vars: { x, y } };
    },
    2,
  ),
  seq(
    "absolute-value",
    "Absolute value",
    "Values",
    [],
    { input: [3, -4, 0, -2], params: {}, value: 2 },
    (xs) => {
      const x = last(xs);
      return x === null ? none : { value: Math.abs(x), vars: { x } };
    },
  ),
  seq(
    "ratio",
    "Ratio with an explicit undefined state",
    "Pairs numerator, denominator",
    [],
    { input: [6, 3, 1, 0, 3, 12], params: {}, value: 0.25 },
    (xs) => {
      const all = pairs(xs);
      if (!all.length) return none;
      const [a, b] = all[all.length - 1];
      return {
        value: b === 0 ? null : a / b,
        vars: { numerator: a, denominator: b },
      };
    },
    2,
  ),
  seq(
    "normalization",
    "Rolling normalization",
    "Values",
    [
      window(4),
      p(
        "mode",
        "mode",
        "Method (1 z-score, 2 min-max, 3 share)",
        [1, 3, 1, 1],
        "",
        "Which normalization is applied to the latest value.",
        "Selects a different definition.",
      ),
    ],
    { input: [2, 4, 4, 6], params: { W: 4, mode: 1 }, value: Math.SQRT2 },
    (xs, { W, mode }) => {
      if (xs.length < W) return none;
      const w = xs.slice(-W);
      const x = w[w.length - 1];
      if (mode === 2) {
        const lo = Math.min(...w);
        const hi = Math.max(...w);
        return {
          value: hi === lo ? null : (x - lo) / (hi - lo),
          vars: { x, min: lo, max: hi },
        };
      }
      if (mode === 3) {
        const total = sum(w.map(Math.abs));
        return {
          value: total === 0 ? null : x / total,
          vars: { x, absoluteTotal: total },
        };
      }
      const { mean, m2 } = moments(w, 0);
      const sd = Math.sqrt(m2 / W);
      return {
        value: sd === 0 ? null : (x - mean) / sd,
        vars: { x, mean, standardDeviation: sd },
      };
    },
  ),
  seq(
    "log-transform",
    "Logarithmic transforms",
    "Values",
    [
      p(
        "mode",
        "mode",
        "Transform (1 ln x, 2 ln(1+x), 3 signed)",
        [1, 3, 1, 3],
        "",
        "Which logarithm is applied.",
        "Selects a different definition.",
      ),
    ],
    { input: [0, -3, 1], params: { mode: 3 }, value: Math.LN2 },
    (xs, { mode }) => {
      const x = last(xs);
      if (x === null) return none;
      const value =
        mode === 1
          ? x > 0
            ? Math.log(x)
            : null
          : mode === 2
            ? x > -1
              ? Math.log1p(x)
              : null
            : Math.sign(x) * Math.log1p(Math.abs(x));
      return { value, vars: { x } };
    },
  ),
  seq(
    "clipping",
    "Clipping",
    "Values",
    [
      p(
        "lo",
        "a",
        "Lower bound",
        [-10, 10, 1, -2],
        "input",
        "Smallest output.",
        "Removes more of the lower tail.",
      ),
      p(
        "hi",
        "b",
        "Upper bound",
        [-10, 10, 1, 2],
        "input",
        "Largest output.",
        "Removes less of the upper tail.",
      ),
    ],
    { input: [1, 5, -7], params: { lo: -2, hi: 2 }, value: -2 },
    (xs, { lo, hi }) => {
      const x = last(xs);
      if (x === null || lo > hi) return none;
      const value = Math.min(hi, Math.max(lo, x));
      return { value, vars: { x, clipped: value === x ? "no" : "yes" } };
    },
  ),
  seq(
    "lag",
    "Lag",
    "Values",
    [
      p(
        "k",
        "k",
        "Lag",
        [0, 20, 1, 2],
        "observations",
        "How far back the output reads.",
        "Older values, longer warm-up.",
      ),
    ],
    { input: [5, 7, 9, 11], params: { k: 2 }, value: 7 },
    (xs, { k }) =>
      xs.length > k
        ? { value: xs[xs.length - 1 - k], vars: { index: xs.length - k } }
        : none,
  ),
  seq(
    "differencing",
    "Differencing",
    "Values",
    [
      p(
        "k",
        "k",
        "Lag",
        [1, 20, 1, 1],
        "observations",
        "Distance between the two values.",
        "Longer horizon, longer warm-up.",
      ),
    ],
    { input: [5, 8, 6], params: { k: 1 }, value: -2 },
    (xs, { k }) => {
      if (xs.length <= k) return none;
      const x = xs[xs.length - 1];
      const previous = xs[xs.length - 1 - k];
      return { value: x - previous, vars: { x, previous } };
    },
  ),
  seq(
    "rolling-sum",
    "Rolling sum",
    "Values",
    [window(3)],
    { input: [4, 1, 2, 5], params: { W: 3 }, value: 8 },
    (xs, { W }) => {
      if (xs.length < W) return none;
      return {
        value: sum(xs.slice(-W)),
        vars: {
          entering: xs[xs.length - 1],
          leaving: xs.length > W ? xs[xs.length - 1 - W] : null,
        },
      };
    },
  ),
  seq(
    "rolling-moments",
    "Rolling mean and variance",
    "Values",
    [
      window(4),
      p(
        "ddof",
        "d",
        "Degrees of freedom removed",
        [0, 1, 1, 1],
        "",
        "1 gives the sample variance, 0 the plug-in variance.",
        "Larger variance for the same window.",
      ),
    ],
    { input: [2, 4, 4, 6], params: { W: 4, ddof: 1 }, value: 8 / 3 },
    (xs, { W, ddof }) => {
      if (xs.length < W) return none;
      const { mean, m2, variance } = moments(xs.slice(-W), ddof);
      return { value: variance, vars: { mean, sumOfSquares: m2 } };
    },
  ),
  seq(
    "ewma",
    "Exponentially weighted mean",
    "Values",
    [
      p(
        "h",
        "h",
        "Half-life",
        [1, 50, 1, 1],
        "observations",
        "Observations after which a weight has halved.",
        "Smoother and slower.",
      ),
      p(
        "seed",
        "seed",
        "Initialization (1 first value, 0 corrected zero)",
        [0, 1, 1, 1],
        "",
        "How the recursion starts.",
        "Selects a different definition.",
      ),
    ],
    { input: [8, 4, 6], params: { h: 1, seed: 1 }, value: 6 },
    (xs, { h, seed }) => {
      if (!xs.length) return none;
      const alpha = 1 - 2 ** (-1 / h);
      let m = seed ? xs[0] : 0;
      for (const x of seed ? xs.slice(1) : xs) m += alpha * (x - m);
      const weight = seed ? 1 : 1 - (1 - alpha) ** xs.length;
      return { value: m / weight, vars: { alpha, state: m, weight } };
    },
  ),
  seq(
    "quantile",
    "Rolling quantile",
    "Values",
    [
      window(5),
      p(
        "q",
        "q",
        "Probability level",
        [0, 1, 0.05, 0.9],
        "",
        "Which quantile is returned.",
        "Moves towards the window maximum.",
      ),
    ],
    { input: [7, 1, 5, 3, 9], params: { W: 5, q: 0.9 }, value: 8.2 },
    (xs, { W, q }) => {
      if (xs.length < W) return none;
      const w = sorted(xs.slice(-W));
      const h = (W - 1) * q;
      const i = Math.floor(h);
      const upper = w[Math.min(i + 1, W - 1)];
      return {
        value: w[i] + (h - i) * (upper - w[i]),
        vars: { position: h, below: w[i], above: upper },
      };
    },
  ),
  seq(
    "histogram",
    "Fixed-bin histogram",
    "Values",
    [
      p(
        "lo",
        "a",
        "Lower edge of first bin",
        [-20, 20, 1, 0],
        "input",
        "Where the bins start.",
        "Shifts every bin.",
      ),
      p(
        "width",
        "w",
        "Bin width",
        [1, 20, 1, 2],
        "input",
        "Width of each bin.",
        "Coarser counts.",
      ),
      p(
        "bins",
        "B",
        "Number of bins",
        [1, 20, 1, 3],
        "",
        "Bins between the underflow and overflow counts.",
        "Wider covered range.",
      ),
    ],
    {
      input: [1, 2, 5, 3, 7, -1],
      params: { lo: 0, width: 2, bins: 3 },
      value: 1 / 3,
    },
    (xs, { lo, width, bins }) => {
      if (!xs.length) return none;
      const counts: number[] = Array(bins).fill(0);
      let under = 0;
      let over = 0;
      for (const x of xs) {
        const b = Math.floor((x - lo) / width);
        if (b < 0) under++;
        else if (b >= bins) over++;
        else counts[b]++;
      }
      return {
        value: Math.max(...counts) / xs.length,
        vars: { counts: counts.join(", "), under, over },
      };
    },
  ),
  seq(
    "regression",
    "Least-squares slope",
    "Pairs x, y",
    [],
    { input: [1, 2, 2, 3, 3, 5], params: {}, value: 1.5 },
    (xs) => {
      const all = pairs(xs);
      if (all.length < 2) return none;
      const c = cross(all);
      if (c.sxx === 0) return none;
      const slope = c.sxy / c.sxx;
      return {
        value: slope,
        vars: { intercept: c.my - slope * c.mx, sxy: c.sxy, sxx: c.sxx },
      };
    },
    2,
  ),
  seq(
    "recursive-least-squares",
    "Recursive least squares, one coefficient",
    "Pairs x, y",
    [
      p(
        "lambda",
        "λ",
        "Forgetting factor",
        [0.5, 1, 0.01, 0.5],
        "",
        "Weight kept by the past at each update.",
        "Longer memory.",
      ),
      p(
        "p0",
        "P₀",
        "Initial inverse information",
        [1, 1000, 1, 1],
        "1/x²",
        "Confidence placed in the zero starting coefficient.",
        "Weaker pull towards zero.",
      ),
    ],
    {
      input: [1, 2, 2, 3, 3, 5],
      params: { lambda: 0.5, p0: 1 },
      value: 148 / 91,
    },
    (xs, { lambda, p0 }) => {
      const all = pairs(xs);
      if (!all.length) return none;
      let beta = 0;
      let P = p0;
      let gain = 0;
      let error = 0;
      for (const [x, y] of all) {
        gain = (P * x) / (lambda + x * x * P);
        error = y - x * beta;
        beta += gain * error;
        P = (P - gain * x * P) / lambda;
      }
      return { value: beta, vars: { priorError: error, gain, P } };
    },
    2,
  ),
  seq(
    "correlation",
    "Pearson correlation",
    "Pairs x, y",
    [],
    {
      input: [1, 2, 2, 3, 3, 5],
      params: {},
      value: 3 / Math.sqrt(28 / 3),
    },
    (xs) => {
      const all = pairs(xs);
      if (all.length < 2) return none;
      const c = cross(all);
      if (c.sxx === 0 || c.syy === 0) return none;
      const r = c.sxy / Math.sqrt(c.sxx * c.syy);
      return {
        value: Math.max(-1, Math.min(1, r)),
        vars: { sxy: c.sxy, sxx: c.sxx, syy: c.syy },
      };
    },
    2,
  ),
  seq(
    "entropy-estimator",
    "Entropy of a symbol sequence",
    "Symbols (integers)",
    [
      p(
        "mm",
        "MM",
        "Miller–Madow correction (0 or 1)",
        [0, 1, 1, 0],
        "",
        "Adds the first-order bias correction.",
        "Switches the correction on.",
      ),
    ],
    {
      input: [1, 1, -1, 1],
      params: { mm: 0 },
      value: -(0.75 * Math.log2(0.75) + 0.25 * Math.log2(0.25)),
    },
    (xs, { mm }) => {
      if (!xs.length) return none;
      const counts = new Map<number, number>();
      for (const x of xs) counts.set(x, (counts.get(x) ?? 0) + 1);
      let h = 0;
      for (const c of counts.values())
        h -= (c / xs.length) * Math.log2(c / xs.length);
      const correction = mm
        ? (counts.size - 1) / (2 * xs.length * Math.LN2)
        : 0;
      return {
        value: h + correction,
        vars: { n: xs.length, observedSymbols: counts.size, correction },
      };
    },
  ),
  seq(
    "distance",
    "Distance between two vectors",
    "Pairs a_i, b_i",
    [
      p(
        "metric",
        "m",
        "Measure (1 L1, 2 L2, 3 cosine)",
        [1, 3, 1, 2],
        "",
        "Which distance is computed.",
        "Selects a different definition.",
      ),
    ],
    { input: [1, 4, 2, 6], params: { metric: 2 }, value: 5 },
    (xs, { metric }) => {
      const all = pairs(xs);
      if (!all.length) return none;
      const l1 = sum(all.map(([a, b]) => Math.abs(a - b)));
      const l2 = Math.sqrt(sum(all.map(([a, b]) => (a - b) ** 2)));
      const na = Math.sqrt(sum(all.map(([a]) => a * a)));
      const nb = Math.sqrt(sum(all.map(([, b]) => b * b)));
      const cosine =
        na === 0 || nb === 0
          ? null
          : 1 - sum(all.map(([a, b]) => a * b)) / (na * nb);
      return {
        value: metric === 1 ? l1 : metric === 2 ? l2 : cosine,
        vars: { l1, l2, cosine },
      };
    },
    2,
  ),
  seq(
    "spatial-projection",
    "Projection onto a bucketed grid",
    "Pairs offset in ticks, mass",
    [
      p(
        "width",
        "w",
        "Bucket width",
        [1, 10, 1, 2],
        "ticks",
        "Ticks collected into one bucket.",
        "Coarser profile.",
      ),
      p(
        "K",
        "K",
        "Buckets on each side",
        [1, 10, 1, 2],
        "",
        "Buckets −K to K−1 are kept.",
        "Wider coverage.",
      ),
    ],
    {
      input: [-3, 4, -1, 2, 0, 5, 1, 1, 7, 3],
      params: { width: 2, K: 2 },
      value: 12,
    },
    (xs, { width, K }) => {
      const all = pairs(xs);
      if (!all.length) return none;
      const buckets: number[] = Array(2 * K).fill(0);
      let outside = 0;
      for (const [offset, mass] of all) {
        const b = Math.floor(offset / width);
        if (b < -K || b >= K) outside += mass;
        else buckets[b + K] += mass;
      }
      return {
        value: sum(buckets),
        vars: { buckets: buckets.join(", "), outside },
      };
    },
    2,
  ),
  seq(
    "convolution",
    "Causal three-point filter",
    "Values",
    [
      p(
        "w0",
        "w₀",
        "Weight on the current value",
        [-2, 2, 0.05, 0.5],
        "",
        "Coefficient at lag 0.",
        "More immediate response.",
      ),
      p(
        "w1",
        "w₁",
        "Weight at lag 1",
        [-2, 2, 0.05, 0.25],
        "",
        "Coefficient at lag 1.",
        "More delay.",
      ),
      p(
        "w2",
        "w₂",
        "Weight at lag 2",
        [-2, 2, 0.05, 0.25],
        "",
        "Coefficient at lag 2.",
        "More delay.",
      ),
    ],
    { input: [4, 8, 2], params: { w0: 0.5, w1: 0.25, w2: 0.25 }, value: 4 },
    (xs, { w0, w1, w2 }) => {
      const n = xs.length;
      if (n < 3) return none;
      const terms = [w0 * xs[n - 1], w1 * xs[n - 2], w2 * xs[n - 3]];
      return { value: sum(terms), vars: { terms: terms.join(", ") } };
    },
  ),
  seq(
    "polynomial-fit",
    "Polynomial fit on a centred index",
    "Profile values",
    [
      p(
        "degree",
        "d",
        "Degree",
        [1, 2, 1, 2],
        "",
        "Line or parabola.",
        "Adds a curvature term.",
      ),
    ],
    { input: [1, 2, 5], params: { degree: 2 }, value: 1 },
    (ys, { degree }) => {
      const n = ys.length;
      if (n <= degree) return none;
      const x = ys.map((_, i) => i - (n - 1) / 2);
      // Centred equally spaced x: odd power sums vanish.
      const s2 = sum(x.map((v) => v * v));
      const s4 = sum(x.map((v) => v ** 4));
      const t0 = sum(ys);
      const t1 = sum(x.map((v, i) => v * ys[i]));
      const t2 = sum(x.map((v, i) => v * v * ys[i]));
      const slope = t1 / s2;
      const curvature =
        degree === 2 ? (n * t2 - s2 * t0) / (n * s4 - s2 * s2) : 0;
      const intercept = (t0 - curvature * s2) / n;
      return {
        value: degree === 2 ? curvature : slope,
        vars: { intercept, slope, curvature },
      };
    },
  ),
  seq(
    "cosine-transform",
    "DCT-II coefficient",
    "Profile values",
    [
      p(
        "k",
        "k",
        "Coefficient index",
        [0, 20, 1, 1],
        "",
        "0 is the total; higher indices are finer shape.",
        "Finer spatial detail.",
      ),
    ],
    {
      input: [1, 2, 3, 4],
      params: { k: 1 },
      value: sum(
        [1, 2, 3, 4].map((x, n) => x * Math.cos((Math.PI / 4) * (n + 0.5))),
      ),
    },
    (xs, { k }) => {
      const N = xs.length;
      if (!N || k >= N) return none;
      return {
        value: sum(
          xs.map((x, n) => x * Math.cos((Math.PI / N) * (n + 0.5) * k)),
        ),
        vars: { N },
      };
    },
  ),
  seq(
    "state-space-filter",
    "Local-level Kalman filter",
    "Observations",
    [
      p(
        "q",
        "q",
        "State noise variance",
        [0, 20, 0.5, 1],
        "input²",
        "How much the hidden level may move per step.",
        "Follows the observations more closely.",
      ),
      p(
        "r",
        "r",
        "Observation noise variance",
        [0.5, 20, 0.5, 1],
        "input²",
        "How noisy each observation is.",
        "Smoother estimate.",
      ),
    ],
    { input: [10, 12, 11], params: { q: 1, r: 1 }, value: 11.125 },
    (ys, { q, r }) => {
      if (!ys.length) return none;
      let level = ys[0];
      let P = r;
      let gain = 1;
      for (const y of ys.slice(1)) {
        const prior = P + q;
        gain = prior / (prior + r);
        level += gain * (y - level);
        P = (1 - gain) * prior;
      }
      return { value: level, vars: { gain, variance: P } };
    },
  ),
];

const trade = (
  t: number,
  price: number,
  qty: number,
  side: 1 | -1 | 0,
): MarketEvent => ({ kind: "trade", t, price, qty, side });

const cumulative: StreamDemo<{ total: number; seen: boolean }> = {
  kind: "stream",
  id: "operators/cumulative-sum",
  title: "Cumulative sum of signed volume",
  params: [],
  init: () => ({ total: 0, seen: false }),
  step(state, event): { state: { total: number; seen: boolean } } & Output {
    if (event.kind === "gap")
      return {
        state: { total: 0, seen: false },
        value: null,
        vars: { reset: "gap" },
      };
    const x = event.kind === "trade" ? event.side * event.qty : 0;
    const next = {
      total: state.total + x,
      seen: state.seen || event.kind === "trade",
    };
    return {
      state: next,
      value: next.seen ? next.total : null,
      vars: { contribution: x },
    };
  },
  example: {
    events: [
      trade(0, 100, 3, 1),
      trade(1, 100, 1, -1),
      trade(2, 100, 5, 0),
      { kind: "gap", t: 3 },
      trade(4, 101, 2, 1),
    ],
    params: {},
    values: [3, 2, 2, null, 2],
  },
};

type Held = { t: number; x: number; y: number } | null;
const timeEwma: StreamDemo<Held> = {
  kind: "stream",
  id: "operators/time-ewma",
  title: "Time-decayed mean of trade price",
  params: [
    p(
      "h",
      "h",
      "Half-life",
      [100, 60000, 100, 1000],
      "ms",
      "Time after which a weight has halved.",
      "Smoother and slower.",
    ),
    p(
      "hold",
      "hold",
      "Value held over the gap (1 current, 2 previous)",
      [1, 2, 1, 1],
      "",
      "Interpolation assumed between observations.",
      "Selects a different definition.",
    ),
  ],
  init: () => null,
  step(state, event, { h, hold }): { state: Held } & Output {
    if (event.kind === "gap") return { state: null, value: null, vars: {} };
    if (event.kind !== "trade")
      return { state, value: state?.x ?? null, vars: {} };
    if (!state)
      return {
        state: { t: event.t, x: event.price, y: event.price },
        value: event.price,
        vars: { alpha: 1 },
      };
    const alpha = 1 - 2 ** (-(event.t - state.t) / h);
    const held = hold === 2 ? state.y : event.price;
    const x = state.x + alpha * (held - state.x);
    return {
      state: { t: event.t, x, y: event.price },
      value: x,
      vars: { elapsed: event.t - state.t, alpha, held },
    };
  },
  example: {
    events: [
      trade(0, 100, 1, 1),
      trade(1000, 104, 1, 1),
      trade(1000, 108, 1, 1),
      trade(2000, 100, 1, -1),
    ],
    params: { h: 1000, hold: 1 },
    values: [100, 102, 102, 101],
  },
};

const eventEwma: StreamDemo<number | null> = {
  kind: "stream",
  id: "operators/event-ewma",
  title: "Event-clocked mean of signed volume",
  params: [
    p(
      "h",
      "h",
      "Half-life",
      [1, 100, 1, 1],
      "clock events",
      "Clock events after which a weight has halved.",
      "Smoother and slower.",
    ),
    p(
      "all",
      "clock",
      "Clock (1 all events, 0 trades only)",
      [0, 1, 1, 1],
      "",
      "Which events advance the decay.",
      "Selects a different clock.",
    ),
  ],
  init: () => null,
  step(state, event, { h, all }): { state: number | null } & Output {
    if (event.kind === "gap") return { state: null, value: null, vars: {} };
    const tick =
      event.kind === "trade" || (all === 1 && event.kind === "timer");
    if (!tick) return { state, value: state, vars: { advanced: "no" } };
    const x = event.kind === "trade" ? event.side * event.qty : 0;
    const alpha = 1 - 2 ** (-1 / h);
    const next = state === null ? x : state + alpha * (x - state);
    return { state: next, value: next, vars: { x, alpha, advanced: "yes" } };
  },
  example: {
    events: [
      trade(0, 100, 4, 1),
      { kind: "timer", t: 500 },
      trade(900, 100, 2, -1),
    ],
    params: { h: 1, all: 1 },
    values: [4, 2, 0],
  },
};

const volumeDecay: StreamDemo<{ signed: number; total: number }> = {
  kind: "stream",
  id: "operators/volume-decay",
  title: "Volume-decayed signed volume",
  params: [
    p(
      "hV",
      "h_V",
      "Volume half-life",
      [1, 1000, 1, 2],
      "quantity",
      "Traded quantity after which a contribution has halved.",
      "Longer memory.",
    ),
  ],
  init: () => ({ signed: 0, total: 0 }),
  step(
    state,
    event,
    { hV },
  ): { state: { signed: number; total: number } } & Output {
    if (event.kind === "gap")
      return { state: { signed: 0, total: 0 }, value: null, vars: {} };
    if (event.kind !== "trade")
      return { state, value: state.total ? state.signed : null, vars: {} };
    const decay = 2 ** (-event.qty / hV);
    const next = {
      signed: decay * state.signed + event.side * event.qty,
      total: decay * state.total + event.qty,
    };
    return {
      state: next,
      value: next.signed,
      vars: { decay, total: next.total, imbalance: next.signed / next.total },
    };
  },
  example: {
    events: [trade(0, 100, 2, 1), trade(1, 100, 2, -1), trade(2, 100, 4, 1)],
    params: { hV: 2 },
    values: [2, -1, 3.75],
  },
};

type Mass = { t: number; s: number; w: number } | null;
const weighted: StreamDemo<Mass> = {
  kind: "stream",
  id: "operators/weighted-accumulator",
  title: "Time-decayed volume-weighted price",
  params: [
    p(
      "h",
      "h",
      "Half-life",
      [100, 60000, 100, 1000],
      "ms",
      "Time after which a mass has halved.",
      "Longer memory.",
    ),
  ],
  init: () => null,
  step(state, event, { h }): { state: Mass } & Output {
    if (event.kind === "gap") return { state: null, value: null, vars: {} };
    if (event.kind !== "trade")
      return { state, value: state ? state.s / state.w : null, vars: {} };
    const decay = state ? 2 ** (-(event.t - state.t) / h) : 0;
    const next = {
      t: event.t,
      s: decay * (state?.s ?? 0) + event.qty * event.price,
      w: decay * (state?.w ?? 0) + event.qty,
    };
    return {
      state: next,
      value: next.s / next.w,
      vars: { decay, weightedSum: next.s, weight: next.w },
    };
  },
  example: {
    events: [
      trade(0, 100, 1, 1),
      trade(1000, 110, 1, 1),
      trade(1000, 104, 2, -1),
    ],
    params: { h: 1000 },
    values: [100, 320 / 3, 368 / 3.5],
  },
};

export const demos: Demo[] = [
  ...sequences,
  cumulative,
  timeEwma,
  eventEwma,
  volumeDecay,
  weighted,
  ...foundationDemos,
];
