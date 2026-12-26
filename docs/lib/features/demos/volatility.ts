// Website demonstrations for the volatility family. Invented inputs.
import type { ParamSpec } from "../../sampling/types";
import type { Demo, Output, Params, SequenceDemo } from "../types";
import * as c from "./volatility-calc";
import { ewmaDemo } from "./volatility-stream";

const param = (
  key: string,
  symbol: string,
  label: string,
  type: "integer" | "number",
  [min, max, step, def]: number[],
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

const eps = param(
  "eps",
  "ε",
  "Additive guard",
  "number",
  [0, 1, 0.001, 0],
  "unit of the guarded term",
  "Added to a denominator or log argument; 0 leaves it undefined instead",
  "Biases ratios toward zero and lifts the floor of logarithms",
);
const jumpScale = param(
  "c",
  "c",
  "Jump coefficient",
  "number",
  [0.5, 3, 0.1, 1],
  "dimensionless",
  "Multiple of bipower variation subtracted from realized variance",
  "Assigns less variance to jumps",
);
const correct = param(
  "correct",
  "m",
  "Small-sample factor (0 off, 1 on)",
  "integer",
  [0, 1, 1, 0],
  "flag",
  "Multiplies bipower variation by M/(M−1)",
  "Removes the missing-product bias",
);
const window = (def: number) =>
  param(
    "w",
    "w",
    "Window",
    "integer",
    [1, 500, 1, def],
    "observations",
    "Number of completed bars in the window",
    "Longer memory and longer warm-up",
  );
const ties = param(
  "ties",
  "τ",
  "Rank convention",
  "integer",
  [0, 2, 1, 0],
  "code",
  "0 draft (≤, includes current), 1 mid-rank, 2 strictly smaller past values",
  "Changes how equal values are counted",
);
const lo = param(
  "lo",
  "q_lo",
  "Low threshold",
  "number",
  [0, 1, 0.01, 0.33],
  "rank",
  "Ranks below this are state 0",
  "More observations are called low",
);
const hi = param(
  "hi",
  "q_hi",
  "High threshold",
  "number",
  [0, 1, 0.01, 0.66],
  "rank",
  "Ranks above this are state 2",
  "Fewer observations are called high",
);
const horizon = (def: number) =>
  param(
    "matched",
    "h",
    "Horizon (0 draft, 1 matched)",
    "integer",
    [0, 1, 1, def],
    "flag",
    "1 multiplies the per-return variance by the bar's return count",
    "Makes numerator and baseline cover the same number of returns",
  );

type Compute = (x: number[], p: Params) => ReturnType<SequenceDemo["compute"]>;
function seq(
  slug: string,
  title: string,
  inputLabel: string,
  params: ParamSpec[],
  compute: Compute,
  input: number[],
  value: number | null,
  overrides: Params = {},
): SequenceDemo {
  const defaults = Object.fromEntries(params.map((p) => [p.key, p.default]));
  return {
    kind: "sequence",
    id: `volatility/${slug}`,
    title,
    inputLabel,
    params,
    compute,
    example: { input, params: { ...defaults, ...overrides }, value },
  };
}
const out = (value: number | null, vars: Output["vars"] = {}) => ({
  value: value === null || !Number.isFinite(value) ? null : value,
  vars,
});

const RETURNS = "Returns in one bar (bp)";
const calm = [3, -4, 12, -5];
const jumpy = [2, -2, 10, -2];

// --- price and return inputs -------------------------------------------
const returns = (log: boolean) => (p: number[]) => {
  const series = p.map((v, i) =>
    i === 0 || !(v > 0 && p[i - 1] > 0)
      ? null
      : log
        ? Math.log(v / p[i - 1])
        : v / p[i - 1] - 1,
  );
  const last = series.length ? series[series.length - 1] : null;
  return { ...out(last, { returns: series.join(", ") }), series };
};

const simple =
  (f: (r: number[], p: Params) => number | null) => (r: number[], p: Params) =>
    out(r.length ? f(r, p) : null, {
      RV: c.realizedVariance(r),
      M: r.length,
    });

type Parts = { rv: number; bv: number; j: number; cont: number };
const jump =
  (f: (x: Parts, p: Params) => number | null) => (r: number[], p: Params) => {
    const x = c.jumpParts(r, p.c ?? 1, p.correct ?? 0);
    return out(x.bv === null ? null : f(x as Parts, p), {
      RV: x.rv,
      BV: x.bv,
      J: x.j,
      C: x.cont,
    });
  };
const jumpParams = [jumpScale, correct, eps];
const jumpDemo = (
  slug: string,
  title: string,
  value: number,
  f: (x: Parts, p: Params) => number | null,
) => seq(slug, title, RETURNS, jumpParams, jump(f), jumpy, value);

// --- realized against expected -----------------------------------------
const SHOCK = "Bar RV (bp²), EWMA variance per return (bp²), return count";
const shock =
  (f: (rv: number, v: number, p: Params) => number | null) =>
  (x: number[], p: Params) => {
    if (x.length !== 3) return out(null);
    const [rv, s2, n] = x;
    const v = p.matched ? n * s2 : s2;
    return out(f(rv, v, p), { RV: rv, baseline: v });
  };
const shockDemo = (
  slug: string,
  title: string,
  value: number,
  f: (rv: number, v: number, p: Params) => number | null,
  matched = 0,
) =>
  seq(
    slug,
    title,
    SHOCK,
    [horizon(matched), eps],
    shock(f),
    [112, 16, 4],
    value,
  );

// --- differences and rolling statistics ----------------------------------
const difference =
  (g: (v: number, p: Params) => number | null, order: 1 | 2) =>
  (x: number[], p: Params) => {
    const y = x.map((v) => g(v, p));
    const series = y.map((v, i) => {
      if (i < order || v === null || y[i - 1] === null) return null;
      if (order === 1) return v - (y[i - 1] as number);
      const z = y[i - 2];
      return z === null ? null : v - 2 * (y[i - 1] as number) + z;
    });
    return {
      ...out(series.length ? series[series.length - 1] : null, {
        transformed: y.join(", "),
      }),
      series,
    };
  };

const rolling =
  (f: (window: number[]) => number) => (x: number[], p: Params) => {
    const series = x.map((_, i) =>
      i + 1 < p.w ? null : f(x.slice(i + 1 - p.w, i + 1)),
    );
    return {
      ...out(series.length ? series[series.length - 1] : null, {
        window: x.slice(-p.w).join(", "),
      }),
      series,
    };
  };

// --- quantile layer ------------------------------------------------------
const last = <T>(x: (T | null)[]) => (x.length ? x[x.length - 1] : null);
const rankDemo = (
  slug: string,
  title: string,
  label: string,
  input: number[],
  w: number,
  value: number,
) =>
  seq(
    slug,
    title,
    label,
    [window(w), ties],
    (x, p) => {
      const series = c.rankSeries(x, p.w, p.ties);
      return { ...out(last(series)), series };
    },
    input,
    value,
  );
const flagDemo = (
  slug: string,
  title: string,
  label: string,
  top: boolean,
  input: number[],
  w: number,
  value: number,
) =>
  seq(
    slug,
    title,
    label,
    [window(w), ties],
    (x, p) => {
      const series = c
        .rankSeries(x, p.w, p.ties)
        .map((q) => (q === null ? null : Number(top ? q > 0.9 : q < 0.1)));
      return {
        ...out(last(series), { q: c.rank(x, p.w, p.ties) }),
        series,
      };
    },
    input,
    value,
  );
const stateDemo = (
  slug: string,
  title: string,
  label: string,
  map: (s: (number | null)[], p: Params) => (number | null)[],
  input: number[],
  value: number,
  extra: ParamSpec[] = [],
) =>
  seq(
    slug,
    title,
    label,
    [window(4), ties, lo, hi, ...extra],
    (x, p) => {
      const states = c.stateSeries(x, p.w, p.lo, p.hi, p.ties);
      const series = map(states, p);
      return {
        ...out(last(series), { states: states.join(", ") }),
        series,
      };
    },
    input,
    value,
  );
const changes = (s: (number | null)[]) =>
  s.map((v, i) =>
    i === 0 || v === null || s[i - 1] === null ? null : Number(v !== s[i - 1]),
  );
const fraction = (state: number) => (s: (number | null)[], p: Params) =>
  s.map((_, i) => {
    const w = s.slice(Math.max(0, i + 1 - p.n), i + 1);
    return w.length < p.n || w.includes(null)
      ? null
      : w.filter((v) => v === state).length / p.n;
  });
const fractionWindow = param(
  "n",
  "n",
  "Fraction window",
  "integer",
  [1, 500, 1, 4],
  "bars",
  "Number of states averaged",
  "Smoother and later",
);

// --- conditional variance recursions --------------------------------------
const coefficient = (
  key: string,
  symbol: string,
  label: string,
  def: number,
  min = 0,
  max = 2,
) =>
  param(
    key,
    symbol,
    label,
    "number",
    [min, max, 0.01, def],
    "dimensionless",
    "Model coefficient, fitted outside the demonstration",
    "Changes the weight of this term",
  );
const omega = (def: number, min = 0) =>
  param(
    "omega",
    "ω",
    "Intercept",
    "number",
    [min, 100, 0.1, def],
    "bp² (log units for log models)",
    "Constant term of the recursion",
    "Raises the variance level",
  );
const h1 = param(
  "h1",
  "h₁",
  "Initial variance",
  "number",
  [0.01, 1000, 0.1, 10],
  "bp²",
  "Variance in force for the first return",
  "Affects early values; the effect decays",
);

function recursion(
  step: (r: number, h: number, i: number, x: number[], p: Params) => number,
) {
  return (x: number[], p: Params) => {
    let h = p.h1;
    const series: number[] = [];
    x.forEach((r, i) => {
      h = step(r, h, i, x, p);
      series.push(h);
    });
    return {
      ...out(x.length ? h : null, { h: series.join(", ") }),
      series,
    };
  };
}

const rangeDemo = (
  slug: string,
  title: string,
  f: (b: c.Ohlc) => number,
  value: number,
) =>
  seq(
    slug,
    title,
    "Bars as open, high, low, close (prices)",
    [],
    (x) => {
      const b = c.bars(x);
      return out(b ? c.mean(b.map(f)) : null, {
        bars: b ? b.length : "invalid OHLC",
      });
    },
    [100, 103, 99, 102],
    value,
  );

export const demos: Demo[] = [
  seq(
    "arithmetic-return",
    "Arithmetic returns",
    "Prices",
    [],
    returns(false),
    [100, 102, 99.96],
    -0.02,
  ),
  seq(
    "log-return",
    "Log returns",
    "Prices",
    [],
    returns(true),
    [100, 105, 100],
    -0.048790164169432,
  ),
  seq(
    "realized-variance",
    "Realized variance",
    RETURNS,
    [],
    simple(c.realizedVariance),
    calm,
    194,
  ),
  seq(
    "realized-volatility",
    "Realized volatility",
    RETURNS,
    [],
    simple((r) => Math.sqrt(c.realizedVariance(r))),
    calm,
    13.92838827718412,
  ),
  seq(
    "downside-semivariance",
    "Downside semivariance",
    RETURNS,
    [],
    simple(c.downside),
    calm,
    41,
  ),
  seq(
    "upside-semivariance",
    "Upside semivariance",
    RETURNS,
    [],
    simple(c.upside),
    calm,
    153,
  ),
  seq(
    "bipower-variation",
    "Bipower variation",
    RETURNS,
    [correct],
    (r, p) => out(c.bipower(r, p.correct), { RV: c.realizedVariance(r) }),
    jumpy,
    69.11503837897544,
  ),
  jumpDemo("jump-variation", "Jump variation", 42.88496162102456, (x) => x.j),
  jumpDemo("log-bipower-var", "Log bipower variation", 4.235772, (x, p) =>
    c.safeLog(x.bv, p.eps),
  ),
  jumpDemo("log-jump-var", "Log jump variation", 3.758521, (x, p) =>
    c.safeLog(x.j, p.eps),
  ),
  jumpDemo("cont-var", "Continuous variance", 69.11503837897544, (x) => x.cont),
  jumpDemo("cont-ratio", "Continuous share", 0.6171, (x, p) =>
    c.ratio(x.cont, x.rv + p.eps),
  ),
  jumpDemo("jump-ratio", "Jump share", 0.3829, (x, p) =>
    c.ratio(x.j, x.rv + p.eps),
  ),
  jumpDemo("jump-to-cont", "Jump-to-continuous ratio", 0.620487, (x, p) =>
    c.ratio(x.j, x.cont + p.eps),
  ),
  jumpDemo("rv-bv-ratio", "Realized-to-bipower ratio", 1.620487, (x, p) =>
    c.ratio(x.rv, x.bv + p.eps),
  ),
  jumpDemo("jump-vs-bv", "Jump-to-bipower ratio", 0.620487, (x, p) =>
    c.ratio(x.j, x.bv + p.eps),
  ),
  seq(
    "rv-minus-bv",
    "Realized minus bipower",
    RETURNS,
    [correct],
    jump((x) => x.rv - x.bv),
    jumpy,
    42.88496162102456,
  ),
  seq(
    "jump-flag",
    "Jump flag",
    RETURNS,
    [
      param(
        "theta",
        "θ",
        "Share threshold",
        "number",
        [0, 1, 0.01, 0.3],
        "share",
        "Flag when the jump share exceeds this",
        "Fewer bars are flagged",
      ),
      ...jumpParams,
    ],
    jump((x, p) => {
      const q = c.ratio(x.j, x.rv + p.eps);
      return q === null ? null : Number(q > p.theta);
    }),
    jumpy,
    1,
  ),
  seq(
    "log-sigma",
    "Log EWMA volatility",
    "EWMA volatility at bar close (bp)",
    [eps],
    (x, p) => out(x.length ? c.safeLog(x[x.length - 1], p.eps) : null),
    [4],
    1.386294361119891,
  ),
  seq(
    "log-realized-vol",
    "Log realized volatility",
    RETURNS,
    [eps],
    (r, p) =>
      out(
        r.length ? c.safeLog(Math.sqrt(c.realizedVariance(r)), p.eps) : null,
        { RV: c.realizedVariance(r) },
      ),
    calm,
    2.63392,
  ),
  shockDemo("shock-ratio-var", "Variance shock ratio", 7, (rv, v, p) =>
    c.ratio(rv, v + p.eps),
  ),
  shockDemo(
    "shock-ratio-vol",
    "Volatility shock ratio",
    2.6457513110645907,
    (rv, v, p) => c.ratio(Math.sqrt(rv), Math.sqrt(v) + p.eps),
  ),
  shockDemo("var-residual", "Variance residual", 96, (rv, v) => rv - v),
  shockDemo(
    "var-residual-norm",
    "Normalized variance residual",
    6,
    (rv, v, p) => c.ratio(rv - v, v + p.eps),
  ),
  shockDemo(
    "vol-surprise-log",
    "Log volatility surprise",
    0.972955,
    (rv, v, p) => {
      const a = c.safeLog(Math.sqrt(rv), p.eps);
      const b = c.safeLog(Math.sqrt(v), p.eps);
      return a === null || b === null ? null : a - b;
    },
  ),
  shockDemo(
    "realized-to-expected-variance",
    "Realized to expected variance",
    1.75,
    (rv, v, p) => c.ratio(rv, v + p.eps),
    1,
  ),
  seq(
    "d-log-sigma",
    "Change in log EWMA volatility",
    "EWMA volatility at successive bar closes (bp)",
    [eps],
    difference((v, p) => c.safeLog(v, p.eps), 1),
    [4, 5, 8],
    0.470003629245736,
  ),
  seq(
    "d-log-realized-vol",
    "Change in log realized volatility",
    "Realized variance of successive bars (bp²)",
    [eps],
    difference((v, p) => c.safeLog(Math.sqrt(v), p.eps), 1),
    [16, 25, 64],
    0.470003629245736,
  ),
  seq(
    "d-jump-ratio",
    "Change in jump share",
    "Jump share of successive bars",
    [],
    difference((v) => v, 1),
    [0.1, 0.4, 0.25],
    -0.15,
  ),
  seq(
    "dd-log-sigma",
    "Second difference of log volatility",
    "EWMA volatility at successive bar closes (bp)",
    [eps],
    difference((v, p) => c.safeLog(v, p.eps), 2),
    [4, 5, 8],
    0.24686,
  ),
  seq(
    "vol-of-vol",
    "Volatility of volatility",
    "EWMA volatility at successive bar closes (bp)",
    [window(3)],
    (x, p) => {
      const d = x
        .slice(1)
        .map((v, i) => Math.log(v / x[i]))
        .slice(-p.w);
      return out(
        d.length === p.w && d.every(Number.isFinite)
          ? c.populationStd(d)
          : null,
        { D: d.join(", ") },
      );
    },
    [4, 5, 4, 8],
    0.374116,
  ),
  seq(
    "surprise-vol-of-vol",
    "Surprise instability",
    "Log volatility surprise of successive bars",
    [window(3)],
    rolling(c.populationStd),
    [0.1, -0.2, 0.4],
    0.244949,
  ),
  seq(
    "jumpiness",
    "Mean jump share",
    "Jump share of successive bars",
    [window(4)],
    rolling(c.mean),
    [0, 0.4, 0, 0.2],
    0.15,
  ),
  seq(
    "jump-clustering",
    "Jump clustering ratio",
    "Jump flags of successive bars (0 or 1)",
    [],
    (f) => {
      const p = f.length ? c.mean(f) : 0;
      const pairs = f.slice(1).map((v, i) => v * f[i]);
      return out(pairs.length && p > 0 ? c.mean(pairs) / (p * p) : null, {
        p,
        pairShare: pairs.length ? c.mean(pairs) : null,
      });
    },
    [0, 1, 1, 0, 0, 1, 1, 0],
    1.142857,
  ),
  seq(
    "var-per-return",
    "Variance per return",
    RETURNS,
    [eps],
    simple((r, p) => c.ratio(c.realizedVariance(r), r.length + p.eps)),
    calm,
    48.5,
  ),
  seq(
    "vol-per-sqrt-n",
    "Volatility per root count",
    RETURNS,
    [eps],
    simple((r, p) =>
      c.ratio(Math.sqrt(c.realizedVariance(r)), Math.sqrt(r.length) + p.eps),
    ),
    calm,
    6.96419413859206,
  ),
  seq(
    "volume-normalized-volatility",
    "Variance per unit of volume",
    "Bar RV (bp²), traded volume (units)",
    [],
    (x) => out(x.length === 2 ? c.ratio(x[0], x[1]) : null),
    [194, 20],
    9.7,
  ),
  seq(
    "event-normalized-volatility",
    "Variance per event",
    "Bar RV (bp²), number of events of the declared type",
    [],
    (x) => out(x.length === 2 ? c.ratio(x[0], x[1]) : null),
    [194, 50],
    3.88,
  ),
  seq(
    "horizons-and-comparability",
    "Converting a per-return variance",
    "Variance per return (bp²), returns in the bar, bar length (s)",
    [],
    (x) => {
      if (x.length !== 3 || !(x[2] > 0)) return out(null);
      const [v, n, t] = x;
      const rate = (v * n) / t;
      return out(Math.sqrt(rate * 31_536_000) / 100, {
        barVariance: v * n,
        ratePerSecond: rate,
      });
    },
    [1, 120, 60],
    79.417882,
  ),
  rankDemo(
    "vol-quantile-rank",
    "Rank of volatility",
    "EWMA volatility at successive bar closes",
    [1, 3, 2, 5, 4],
    5,
    0.8,
  ),
  rankDemo(
    "surprise-quantile-rank",
    "Rank of volatility surprise",
    "Log volatility surprise of successive bars",
    [0.1, -0.3, 0.2, 0.0],
    4,
    0.5,
  ),
  rankDemo(
    "jump-quantile-rank",
    "Rank of jump share",
    "Jump share of successive bars",
    [0, 0, 0, 0, 0],
    5,
    1,
  ),
  flagDemo(
    "vol-top-decile-flag",
    "Top decile flag",
    "EWMA volatility at successive bar closes",
    true,
    [1, 2, 3, 4, 5, 6, 7, 8, 9, 10],
    10,
    1,
  ),
  flagDemo(
    "vol-bottom-decile-flag",
    "Bottom decile flag",
    "EWMA volatility at successive bar closes",
    false,
    [10, 9, 8, 7, 6, 5, 4, 3, 2, 1],
    10,
    0,
  ),
  flagDemo(
    "surprise-extreme-flag",
    "Extreme surprise flag",
    "Log volatility surprise of successive bars",
    true,
    [0.1, 0, -0.1, 0.05, 0.5],
    5,
    1,
  ),
  flagDemo(
    "jump-extreme-flag",
    "Extreme jump flag",
    "Jump share of successive bars",
    true,
    [0, 0, 0, 0, 0],
    5,
    1,
  ),
  stateDemo(
    "vol-quantile-state",
    "Volatility state",
    "EWMA volatility at successive bar closes",
    (s) => s,
    [2, 3, 4, 1],
    0,
  ),
  stateDemo(
    "jump-quantile-state",
    "Jump state",
    "Jump share of successive bars",
    (s) => s,
    [0, 0.1, 0.3, 0.2],
    2,
  ),
  stateDemo(
    "vol-state-change-flag",
    "Volatility state change",
    "EWMA volatility at successive bar closes",
    changes,
    [1, 2, 3, 4, 0.5],
    1,
  ),
  stateDemo(
    "jump-state-change-flag",
    "Jump state change",
    "Jump share of successive bars",
    changes,
    [0, 0, 0, 0, 0.4],
    0,
  ),
  stateDemo(
    "vol-quantile-duration",
    "Bars in the volatility state",
    "EWMA volatility at successive bar closes",
    c.durations,
    [1, 2, 3, 4, 5, 6],
    3,
  ),
  stateDemo(
    "jump-duration",
    "Bars in the jump state",
    "Jump share of successive bars",
    c.durations,
    [0, 0.1, 0.2, 0.3, 0, 0],
    1,
  ),
  stateDemo(
    "high-vol-fraction",
    "Share of high-volatility bars",
    "EWMA volatility at successive bar closes",
    fraction(2),
    [1, 2, 3, 4, 5, 0, 6],
    0.75,
    [fractionWindow],
  ),
  stateDemo(
    "low-vol-fraction",
    "Share of low-volatility bars",
    "EWMA volatility at successive bar closes",
    fraction(0),
    [1, 2, 3, 4, 5, 0, 6],
    0.25,
    [fractionWindow],
  ),
  rangeDemo("parkinson", "Parkinson estimator", c.parkinson, 56585.52),
  rangeDemo("garman-klass", "Garman–Klass estimator", c.garmanKlass, 63295.89),
  rangeDemo(
    "rogers-satchell",
    "Rogers–Satchell estimator",
    c.rogersSatchell,
    58841.32,
  ),
  seq(
    "yang-zhang",
    "Yang–Zhang estimator",
    "At least three bars as open, high, low, close",
    [],
    (x) => {
      const b = c.bars(x);
      const y = b && c.yangZhang(b);
      return y
        ? out(y.value, { Vo: y.vo, Vc: y.vc, Vrs: y.vrs, k: y.k })
        : out(null);
    },
    [100, 101, 99, 100, 101, 103, 100, 102, 101, 102, 98, 99],
    68655.29,
  ),
  seq(
    "arch",
    "ARCH(1) recursion",
    "Successive returns (bp)",
    [omega(8), coefficient("alpha", "α", "Shock weight", 0.5), h1],
    recursion((r, _h, _i, _x, p) => p.omega + p.alpha * r * r),
    [3, -4],
    16,
  ),
  seq(
    "garch",
    "GARCH(2,1) recursion",
    "Successive returns (bp)",
    [
      omega(1),
      coefficient("alpha", "α₁", "First shock weight", 0.1),
      coefficient("alpha2", "α₂", "Second shock weight", 0.05),
      coefficient("beta", "β₁", "Variance weight", 0.8),
      h1,
    ],
    recursion(
      (r, h, i, x, p) =>
        p.omega +
        p.alpha * r * r +
        p.alpha2 * (i ? x[i - 1] ** 2 : p.h1) +
        p.beta * h,
    ),
    [3, -4],
    11.37,
  ),
  seq(
    "garch-11",
    "GARCH(1,1) recursion",
    "Successive returns (bp)",
    [
      omega(1),
      coefficient("alpha", "α", "Shock weight", 0.1),
      coefficient("beta", "β", "Variance weight", 0.8),
      h1,
    ],
    recursion((r, h, _i, _x, p) => p.omega + p.alpha * r * r + p.beta * h),
    [3, -4],
    10.52,
  ),
  seq(
    "gjr-garch",
    "GJR-GARCH(1,1) recursion",
    "Successive returns (bp)",
    [
      omega(1),
      coefficient("alpha", "α", "Shock weight", 0.05),
      coefficient("gamma", "γ", "Extra weight on negative returns", 0.1),
      coefficient("beta", "β", "Variance weight", 0.8),
      h1,
    ],
    recursion(
      (r, h, _i, _x, p) =>
        p.omega + (p.alpha + (r < 0 ? p.gamma : 0)) * r * r + p.beta * h,
    ),
    [3, -4],
    10.96,
  ),
  seq(
    "egarch",
    "EGARCH(1,1) recursion, Gaussian centring",
    "Successive returns (bp)",
    [
      omega(0.2, -10),
      coefficient("alpha", "α", "Magnitude weight", 0.1, -1),
      coefficient("gamma", "γ", "Sign weight", -0.05, -1),
      coefficient("beta", "β", "Log-variance persistence", 0.9, -1, 1),
      h1,
    ],
    recursion((r, h, _i, _x, p) => {
      const z = r / Math.sqrt(h);
      return Math.exp(
        p.omega +
          p.beta * Math.log(h) +
          p.alpha * (Math.abs(z) - Math.sqrt(2 / Math.PI)) +
          p.gamma * z,
      );
    }),
    [3],
    9.393,
  ),
  seq(
    "realized-garch",
    "Log-linear Realized GARCH(1,1) recursion",
    "Pairs of return (bp) and realized measure (bp²), one pair per period",
    [
      omega(0.2, -10),
      coefficient("beta", "β", "Log-variance persistence", 0.6, -1, 1),
      coefficient("gamma", "γ", "Weight on the realized measure", 0.3, -1, 1),
      coefficient("xi", "ξ", "Measurement intercept", 0, -5, 5),
      coefficient("phi", "φ", "Measurement loading", 1),
      h1,
    ],
    (x, p) => {
      if (!x.length || x.length % 2) return out(null);
      let h = p.h1;
      const series: number[] = [];
      const u: number[] = [];
      for (let i = 0; i < x.length; i += 2) {
        const m = x[i + 1];
        if (!(m > 0)) return out(null);
        // The leverage function τ(z) is set to zero, so r is not needed here.
        u.push(Math.log(m) - p.xi - p.phi * Math.log(h));
        h = Math.exp(p.omega + p.beta * Math.log(h) + p.gamma * Math.log(m));
        series.push(h);
      }
      return { ...out(h, { u: u.join(", ") }), series };
    },
    [3, 16],
    11.17107,
  ),
  ewmaDemo("ewma-variance", "EWMA variance", false),
  ewmaDemo("ewma-volatility", "EWMA volatility", true),
];
