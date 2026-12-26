import type { MarketEvent, ParamSpec } from "../../sampling/types";
import type { Demo, Output, Params, SequenceDemo, StreamDemo } from "../types";

// Website demonstrations for the estimation and regimes families. They favour
// readability over speed and are not the proposed Rust engine.

const num = (
  key: string,
  symbol: string,
  label: string,
  value: number,
  min: number,
  max: number,
  step: number,
  meaning: string,
  raising: string,
  unit = "input units",
  type: ParamSpec["type"] = "number",
): ParamSpec => ({
  key,
  symbol,
  label,
  type,
  min,
  max,
  step,
  default: value,
  unit,
  meaning,
  raising,
});

type Result = Output & { series?: (number | null)[] };
const undefinedBecause = (reason: string): Result => ({
  value: null,
  vars: { reason },
});

const last = <T>(a: T[]): T | null => (a.length ? a[a.length - 1] : null);
const sum = (a: number[]) => a.reduce((s, v) => s + v, 0);
const mean = (a: number[]) => sum(a) / a.length;
const sse = (a: number[]) => {
  const m = mean(a);
  return sum(a.map((v) => (v - m) ** 2));
};
const join = (a: (number | null)[]) =>
  a.map((v) => (v === null ? "-" : Number(v.toFixed(4)))).join(", ");

// ---- Kalman filter and smoother (scalar local level) ----

function filter(y: number[], p: Params) {
  let x = p.x0;
  let P = p.P0;
  const xs: number[] = [];
  const Ps: number[] = [];
  const priors: number[] = [];
  let gain: number | null = null;
  let innovation: number | null = null;
  for (const v of y) {
    const prior = P + p.Q;
    gain = prior / (prior + p.R);
    innovation = v - x;
    x += gain * innovation;
    P = (1 - gain) * prior;
    priors.push(prior);
    xs.push(x);
    Ps.push(P);
  }
  return { xs, Ps, priors, gain, innovation };
}

const kalmanParams = [
  num(
    "Q",
    "Q",
    "Process variance",
    1,
    0,
    100,
    0.1,
    "Variance of the level's step",
    "Follows observations faster",
    "squared input units",
  ),
  num(
    "R",
    "R",
    "Observation variance",
    2,
    0.1,
    100,
    0.1,
    "Variance of the measurement noise",
    "Trusts each observation less",
    "squared input units",
  ),
  num(
    "x0",
    "x̂₀",
    "Prior level",
    10,
    -1000,
    1000,
    1,
    "Level assumed before any observation",
    "Raises early estimates",
  ),
  num(
    "P0",
    "P₀",
    "Prior variance",
    1,
    0,
    1000,
    0.1,
    "Uncertainty of the prior level",
    "Forgets the prior faster",
    "squared input units",
  ),
];
const kalmanExample = { Q: 1, R: 2, x0: 10, P0: 1 };

const kalman: SequenceDemo = {
  id: "estimation/kalman-filter",
  title: "Local-level Kalman filter",
  kind: "sequence",
  inputLabel: "Observations y",
  params: kalmanParams,
  compute(y, p): Result {
    const f = filter(y, p);
    return {
      value: last(f.xs),
      series: f.xs,
      vars: {
        "filtered levels": join(f.xs),
        "last gain": f.gain,
        "last innovation": f.innovation,
        "filtered variance": last(f.Ps),
      },
    };
  },
  example: { input: [12, 11, 14], params: kalmanExample, value: 12.5 },
};

const smoother: SequenceDemo = {
  id: "estimation/kalman-smoother",
  title: "Filtered and smoothed level",
  kind: "sequence",
  inputLabel: "Observations y (the whole sample)",
  params: kalmanParams,
  compute(y, p): Result {
    const f = filter(y, p);
    const xs = [...f.xs];
    const Ps = [...f.Ps];
    for (let t = y.length - 2; t >= 0; t--) {
      const J = f.Ps[t] / f.priors[t + 1];
      xs[t] = f.xs[t] + J * (xs[t + 1] - f.xs[t]);
      Ps[t] = f.Ps[t] + J * J * (Ps[t + 1] - f.priors[t + 1]);
    }
    return {
      value: y.length ? xs[0] : null,
      series: xs,
      vars: {
        "filtered (causal)": join(f.xs),
        "smoothed (uses later data)": join(xs),
        "smoothed variances": join(Ps),
      },
    };
  },
  example: { input: [12, 11, 14], params: kalmanExample, value: 11.375 },
};

// ---- Recursive least squares and exponential weighting ----

const rls: SequenceDemo = {
  id: "estimation/recursive-least-squares",
  title: "Scalar recursive least squares",
  kind: "sequence",
  inputLabel: "Pairs x1, y1, x2, y2, …",
  params: [
    num(
      "lambda",
      "λ",
      "Forgetting factor",
      0.5,
      0.01,
      1,
      0.01,
      "Weight multiplier per observation",
      "Longer memory",
      "dimensionless",
    ),
    num(
      "beta0",
      "β₀",
      "Prior coefficient",
      0,
      -100,
      100,
      0.1,
      "Coefficient before any data",
      "Raises early estimates",
      "y per x",
    ),
    num(
      "P0",
      "P₀",
      "Initial inverse information",
      1,
      0.001,
      1000000,
      1,
      "Inverse weight of the prior",
      "Weaker prior",
      "1 / x²",
    ),
  ],
  compute(input, p): Result {
    let beta = p.beta0;
    let P = p.P0;
    let error: number | null = null;
    let gain: number | null = null;
    const series: number[] = [];
    for (let i = 0; i + 1 < input.length; i += 2) {
      const [x, y] = [input[i], input[i + 1]];
      const d = p.lambda + x * P * x;
      gain = (P * x) / d;
      error = y - beta * x;
      beta += gain * error;
      P = P / d; // scalar form of (P - K x P) / lambda
      series.push(beta);
    }
    return {
      value: last(series),
      series,
      vars: {
        coefficients: join(series),
        P,
        "last gain": gain,
        "last one-step error": error,
      },
    };
  },
  example: {
    input: [1, 2, 1, 4, 2, 6],
    params: { lambda: 0.5, beta0: 0, P0: 1 },
    value: 116 / 39,
  },
};

const ewMean: SequenceDemo = {
  id: "estimation/exponentially-weighted-estimation",
  title: "Exponentially weighted mean and variance",
  kind: "sequence",
  inputLabel: "Observations x",
  params: [
    num(
      "h",
      "h",
      "Half-life",
      1,
      0.1,
      1000,
      0.1,
      "Observations for a weight to halve",
      "Longer memory",
      "observations",
    ),
  ],
  compute(input, p): Result {
    const lambda = 2 ** (-1 / p.h);
    let W = 0;
    let W2 = 0;
    let m = 0;
    let C = 0;
    const series: number[] = [];
    for (const x of input) {
      W = lambda * W + 1;
      W2 = lambda * lambda * W2 + 1;
      const d = x - m;
      m += d / W;
      C = lambda * C + d * (x - m);
      series.push(m);
    }
    return {
      value: last(series),
      series,
      vars: {
        means: join(series),
        "total weight": W,
        "effective sample size": W ? (W * W) / W2 : null,
        "weighted variance": W ? C / W : null,
      },
    };
  },
  example: { input: [4, 8, 6], params: { h: 1 }, value: 44 / 7 },
};

// ---- CUSUM family ----

const page: SequenceDemo = {
  id: "regimes/page-cusum",
  title: "Page's one-sided CUSUM",
  kind: "sequence",
  inputLabel: "Scores or observations x",
  params: [
    num(
      "k",
      "k",
      "Reference value",
      1,
      -100,
      100,
      0.1,
      "Subtracted from every observation",
      "Ignores larger shifts",
    ),
    num(
      "h",
      "h",
      "Decision interval",
      2,
      0.1,
      1000,
      0.1,
      "Signal when the sum reaches this",
      "Fewer alarms, longer delay",
    ),
  ],
  compute(input, p): Result {
    let w = 0;
    let onset = 0;
    const series: number[] = [];
    const alarms: string[] = [];
    input.forEach((x, i) => {
      w = Math.max(0, w + x - p.k);
      series.push(w);
      if (w >= p.h) {
        alarms.push(`n=${i + 1} (excursion from ${onset + 1})`);
        w = 0;
      }
      if (w === 0) onset = i + 1;
    });
    return {
      value: last(series),
      series,
      vars: { W: join(series), alarms: alarms.join("; ") || "none" },
    };
  },
  example: { input: [0.5, 1.5, 2, 0, 2.5], params: { k: 1, h: 2 }, value: 2 },
};

type Two = { previous: number | null; up: number; down: number };
const twoEvents: MarketEvent[] = [
  ...[100, 101, 103, 103, 102, 99].map((price, t): MarketEvent => ({
    kind: "trade",
    t,
    price,
    qty: 1,
    side: 0,
  })),
  { kind: "gap", t: 6 },
  { kind: "trade", t: 7, price: 110, qty: 1, side: 0 },
  { kind: "trade", t: 8, price: 111, qty: 1, side: 0 },
];

const twoSided: StreamDemo<Two> = {
  id: "regimes/two-sided-cusum",
  title: "Two-sided CUSUM of trade-price changes",
  kind: "stream",
  params: [
    num(
      "k",
      "k",
      "Reference value",
      0.5,
      0,
      100,
      0.5,
      "Drift removed from each change",
      "Ignores slower moves",
      "ticks",
    ),
    num(
      "h",
      "h",
      "Decision interval",
      3,
      0.5,
      1000,
      0.5,
      "Signal when a sum reaches this",
      "Fewer alarms",
      "ticks",
    ),
  ],
  init: () => ({ previous: null, up: 0, down: 0 }),
  step(state, event, p): Output & { state: Two } {
    if (event.kind === "gap")
      return {
        state: { previous: null, up: 0, down: 0 },
        value: null,
        vars: { reset: "gap" },
      };
    if (event.kind !== "trade" || state.previous === null)
      return {
        state:
          event.kind === "trade" ? { ...state, previous: event.price } : state,
        value: null,
        vars: { "S+": state.up, "S-": state.down },
      };
    const y = event.price - state.previous;
    const up = Math.max(0, state.up + y - p.k);
    const down = Math.min(0, state.down + y + p.k);
    const signal = up >= p.h ? "up" : down <= -p.h ? "down" : "none";
    return {
      state: {
        previous: event.price,
        up: signal === "up" ? 0 : up,
        down: signal === "down" ? 0 : down,
      },
      value: up >= -down ? up : down,
      vars: { y, "S+": up, "S-": down, signal },
    };
  },
  example: {
    events: twoEvents,
    params: { k: 0.5, h: 3 },
    values: [null, 0.5, 2, 1.5, -0.5, -3, null, null, 0.5],
  },
};

/** Recursive residuals of a constant-only regression, from the second value on. */
export function recursiveResiduals(y: number[]) {
  const w: number[] = [];
  let m = y[0] ?? 0;
  for (let r = 1; r < y.length; r++) {
    w.push((y[r] - m) * Math.sqrt(r / (r + 1)));
    m += (y[r] - m) / (r + 1);
  }
  return w;
}

const bde: SequenceDemo = {
  id: "regimes/recursive-residual-cusum",
  title: "Brown–Durbin–Evans CUSUM, constant regressor",
  kind: "sequence",
  inputLabel: "Observations y (complete sample)",
  params: [
    num(
      "a",
      "a",
      "Boundary constant",
      0.948,
      0.85,
      1.143,
      0.001,
      "0.850, 0.948, 1.143 for 10%, 5%, 1%",
      "Wider boundaries",
      "dimensionless",
    ),
  ],
  compute(y, p): Result {
    const T = y.length;
    const sigma = T > 1 ? Math.sqrt(sse(y) / (T - 1)) : 0;
    if (!(sigma > 0)) return undefinedBecause("needs two distinct values");
    let c = 0;
    const W = recursiveResiduals(y).map((w) => (c += w) / sigma);
    const root = Math.sqrt(T - 1);
    const boundary = W.map((_, i) => p.a * (root + (2 * (i + 1)) / root));
    const crossed = W.findIndex((v, i) => Math.abs(v) > boundary[i]);
    return {
      value: last(W),
      series: [null, ...W],
      vars: {
        sigma,
        W: join(W),
        boundary: join(boundary),
        "first crossing (r)": crossed < 0 ? "none" : crossed + 2,
      },
    };
  },
  example: {
    input: [1, 3, 2, 6, 8],
    params: { a: 0.948 },
    value: (Math.SQRT2 + Math.sqrt(12) + Math.sqrt(20)) / Math.sqrt(8.5),
  },
};

const squares: SequenceDemo = {
  id: "regimes/cusum-of-squares",
  title: "CUSUM of squared recursive residuals",
  kind: "sequence",
  inputLabel: "Observations y (complete sample)",
  params: [],
  compute(y): Result {
    const q = recursiveResiduals(y).map((w) => w * w);
    const total = sum(q);
    if (!(total > 0)) return undefinedBecause("all residuals are zero");
    let c = 0;
    const s = q.map((v) => (c += v) / total);
    const gap = s.map((v, i) => Math.abs(v - (i + 1) / s.length));
    return {
      value: Math.max(...gap),
      series: [null, ...s],
      vars: { s: join(s), "distance from E[s]": join(gap) },
    };
  },
  example: { input: [1, 3, 2, 6, 8], params: {}, value: 15 / 34 },
};

const monitor: SequenceDemo = {
  id: "regimes/monitoring-cusum",
  title: "Monitoring CUSUM after a stable history",
  kind: "sequence",
  inputLabel: "Observations y (history first)",
  params: [
    num(
      "m",
      "m",
      "History length",
      3,
      2,
      1000,
      1,
      "Observations assumed stable",
      "Better variance estimate",
      "observations",
      "integer",
    ),
    num(
      "a2",
      "a²",
      "Boundary constant",
      7.78,
      1,
      20,
      0.01,
      "7.78 gives about 5% asymptotic size",
      "Fewer false alarms",
      "dimensionless",
    ),
  ],
  compute(y, p): Result {
    if (y.length < p.m) return undefinedBecause("history incomplete");
    const sigma = Math.sqrt(sse(y.slice(0, p.m)) / (p.m - 1));
    if (!(sigma > 0)) return undefinedBecause("history has zero variance");
    let c = 0;
    const S = recursiveResiduals(y).map((w) => (c += w) / sigma);
    const watched: (number | null)[] = [];
    const bound: (number | null)[] = [];
    let alarm: number | string = "none";
    for (let n = p.m + 1; n <= y.length; n++) {
      const b = Math.sqrt(n * (p.a2 + Math.log(n / p.m)));
      watched.push(S[n - 2]);
      bound.push(b);
      if (alarm === "none" && Math.abs(S[n - 2]) >= b) alarm = n;
    }
    return {
      value: last(watched),
      series: [...Array(p.m).fill(null), ...watched],
      vars: {
        "history sigma": sigma,
        S: join(watched),
        boundary: join(bound),
        "alarm at n": alarm,
      },
    };
  },
  example: {
    input: [1, 3, 2, 6, 8],
    params: { m: 3, a2: 7.78 },
    value: Math.SQRT2 + Math.sqrt(12) + Math.sqrt(20),
  },
};

const adaptive: SequenceDemo = {
  id: "regimes/adaptive-rls-cusum",
  title: "Forgetting-factor residual CUSUM, constant regressor",
  kind: "sequence",
  inputLabel: "Observations y",
  params: [
    num(
      "h",
      "h_β",
      "Regression half-life",
      1,
      0.1,
      1000,
      0.1,
      "Observations for a weight to halve",
      "Slower adaptation",
      "observations",
    ),
    num(
      "sigma",
      "σ",
      "Noise scale",
      1,
      0.001,
      1000,
      0.1,
      "Assumed residual standard deviation",
      "Smaller standardized residuals",
    ),
  ],
  compute(y, p): Result {
    const lambda = 2 ** (-1 / p.h);
    let beta = y[0];
    let P = 1;
    let Q = 1;
    let S = 0;
    let draft = 0;
    const series: (number | null)[] = y.length ? [null] : [];
    for (const v of y.slice(1)) {
      const e = v - beta;
      S += e / (p.sigma * Math.sqrt(1 + P * P * Q));
      draft += e / Math.sqrt(1 + P);
      series.push(S);
      beta += (P / (lambda + P)) * e;
      P = P / (lambda + P);
      Q = lambda * lambda * Q + 1;
    }
    return {
      value: y.length > 1 ? S : null,
      series,
      vars: {
        "corrected S": join(series),
        "original-draft S": draft,
        coefficient: beta ?? null,
      },
    };
  },
  example: {
    input: [0, 0, 3, 3],
    params: { h: 1, sigma: 1 },
    value: 3 / Math.sqrt(14 / 9) + 9 / 7 / Math.sqrt(10 / 7),
  },
};

// ---- Change points, shifts and breaks ----

const changePoint: SequenceDemo = {
  id: "regimes/change-point-detection",
  title: "Retrospective single change point",
  kind: "sequence",
  inputLabel: "Observations x (complete sample)",
  params: [],
  compute(x): Result {
    if (x.length < 2) return undefinedBecause("needs two values");
    const m = mean(x);
    let c = 0;
    const S = x.map((v) => (c += v - m));
    const a = S.slice(0, -1).map(Math.abs);
    const best = Math.max(...a);
    return {
      value: best > 1e-12 ? a.indexOf(best) + 1 : null,
      series: S,
      vars: { "centred partial sums": join(S), maximum: best },
    };
  },
  example: { input: [1, 2, 1, 2, 5, 6, 5, 6], params: {}, value: 4 },
};

const shift: SequenceDemo = {
  id: "regimes/distribution-shift",
  title: "Reference against current window",
  kind: "sequence",
  inputLabel: "Observations x (reference first)",
  params: [
    num(
      "n",
      "n",
      "Reference size",
      4,
      1,
      1000,
      1,
      "First observations, frozen",
      "Smoother reference",
      "observations",
      "integer",
    ),
    num(
      "m",
      "m",
      "Current size",
      4,
      1,
      1000,
      1,
      "Most recent observations",
      "Slower, less noisy",
      "observations",
      "integer",
    ),
  ],
  compute(x, p): Result {
    if (x.length < p.n + p.m) return undefinedBecause("windows not full");
    const ref = x.slice(0, p.n);
    const cur = x.slice(-p.m);
    const cdf = (a: number[], t: number) =>
      a.filter((v) => v <= t).length / a.length;
    const D = Math.max(
      ...[...ref, ...cur].map((t) => Math.abs(cdf(ref, t) - cdf(cur, t))),
    );
    return {
      value: D,
      vars: {
        reference: join(ref),
        current: join(cur),
        "mean difference": mean(cur) - mean(ref),
      },
    };
  },
  example: {
    input: [1, 2, 3, 4, 3, 4, 5, 6],
    params: { n: 4, m: 4 },
    value: 0.5,
  },
};

const chow: SequenceDemo = {
  id: "regimes/structural-break-diagnostics",
  title: "Chow and sup-F statistics for a change in mean",
  kind: "sequence",
  inputLabel: "Observations y (complete sample)",
  params: [
    num(
      "tau",
      "τ",
      "Candidate break",
      4,
      1,
      1000,
      1,
      "Last observation of the first regime",
      "Moves the split later",
      "observations",
      "integer",
    ),
  ],
  compute(y, p): Result {
    const n = y.length;
    const F = (t: number) => {
      const split = sse(y.slice(0, t)) + sse(y.slice(t));
      return split > 0 ? (sse(y) - split) / (split / (n - 2)) : null;
    };
    if (n < 3 || p.tau >= n) return undefinedBecause("invalid split");
    const all = Array.from({ length: n - 1 }, (_, i) => F(i + 1));
    const finite = all.filter((v): v is number => v !== null);
    return {
      value: F(p.tau),
      series: [...all, null],
      vars: {
        "F by split": join(all),
        "largest F (untrimmed)": finite.length ? Math.max(...finite) : null,
      },
    };
  },
  example: { input: [1, 2, 1, 2, 5, 6, 5, 6], params: { tau: 4 }, value: 96 },
};

// ---- Regime descriptions ----

const stateParam = (
  key: string,
  symbol: string,
  label: string,
  value: number,
) =>
  num(
    key,
    symbol,
    label,
    value,
    0,
    20,
    1,
    "Integer state code",
    "Selects another state",
    "state code",
    "integer",
  );
const codes = [0, 0, 0, 1, 1, 0, 0, 2, 2, 2];

const persistence: SequenceDemo = {
  id: "regimes/regime-persistence",
  title: "Probability of staying in a state",
  kind: "sequence",
  inputLabel: "State codes, one per observation",
  params: [stateParam("s", "i", "State", 0)],
  compute(x, p): Result {
    let from = 0;
    let stay = 0;
    for (let t = 1; t < x.length; t++)
      if (x[t - 1] === p.s) {
        from++;
        if (x[t] === p.s) stay++;
      }
    const q = from ? stay / from : null;
    return {
      value: q,
      vars: {
        "transitions from state": from,
        "of which stay": stay,
        "implied mean duration": q === null || q === 1 ? null : 1 / (1 - q),
        "occupancy fraction": x.length
          ? x.filter((v) => v === p.s).length / x.length
          : null,
      },
    };
  },
  example: { input: codes, params: { s: 0 }, value: 0.6 },
};

const duration: SequenceDemo = {
  id: "regimes/regime-duration",
  title: "Age of the current state",
  kind: "sequence",
  inputLabel: "State codes, one per observation",
  params: [],
  compute(x): Result {
    let d = 0;
    const completed: number[] = [];
    const series = x.map((v, t) => {
      if (t > 0 && v !== x[t - 1]) {
        completed.push(d);
        d = 0;
      }
      return ++d;
    });
    return {
      value: last(series),
      series,
      vars: {
        ages: join(series),
        "completed spells": join(completed),
        "open spell (censored)": d,
      },
    };
  },
  example: { input: codes, params: {}, value: 3 },
};

const intensity: SequenceDemo = {
  id: "regimes/transition-intensity",
  title: "Transition intensity between two states",
  kind: "sequence",
  inputLabel: "Pairs t1, state1, t2, state2, …",
  params: [
    stateParam("i", "i", "From state", 0),
    stateParam("j", "j", "To state", 1),
  ],
  compute(input, p): Result {
    let time = 0;
    let count = 0;
    for (let k = 2; k + 1 < input.length; k += 2) {
      const [t0, s0, t1, s1] = input.slice(k - 2, k + 2);
      if (t1 < t0) return undefinedBecause("times must not decrease");
      if (s0 === p.i) {
        time += t1 - t0;
        if (s1 === p.j && p.j !== p.i) count++;
      }
    }
    return {
      value: time > 0 && p.i !== p.j ? count / time : null,
      vars: { "transitions i to j": count, "time spent in i": time },
    };
  },
  example: {
    input: [0, 0, 4, 1, 6, 0, 11, 1, 13, 1],
    params: { i: 0, j: 1 },
    value: 2 / 9,
  },
};

export const demos: Demo[] = [
  kalman,
  smoother,
  rls,
  ewMean,
  page,
  twoSided,
  bde,
  squares,
  monitor,
  adaptive,
  changePoint,
  shift,
  chow,
  persistence,
  duration,
  intensity,
];
