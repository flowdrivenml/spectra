// Distances, profile transport and state change over short editable vectors.
import {
  none,
  param,
  parts,
  sequence,
  show,
  sum,
  mean,
} from "./geometry-common";

const twoVectors = "Vector x, then vector y (equal lengths)";
const twoProfiles = "Profile before (bin 1 first), then profile after";

export const normalise = (x: number[]) => {
  const total = sum(x);
  return total > 0 && x.every((v) => v >= 0) ? x.map((v) => v / total) : null;
};
const cumulative = (x: number[]) => {
  let c = 0;
  return x.map((v) => (c += v));
};
/** Flux across each boundary, positive towards higher bins. */
export const flux = (p: number[], q: number[]) => {
  const a = cumulative(p);
  const b = cumulative(q);
  return a.slice(0, -1).map((v, i) => v - b[i]);
};
export const wasserstein1 = (p: number[], q: number[], width = 1) =>
  width * sum(flux(p, q).map(Math.abs));

export const dot = (x: number[], y: number[]) => sum(x.map((v, i) => v * y[i]));
export const euclid = (x: number[], y: number[]) =>
  Math.hypot(...x.map((v, i) => v - y[i]));
export const manhattan = (x: number[], y: number[]) =>
  sum(x.map((v, i) => Math.abs(v - y[i])));
export const cosine = (x: number[], y: number[]) => {
  const n = Math.sqrt(dot(x, x) * dot(y, y));
  return n > 0 ? Math.max(-1, Math.min(1, dot(x, y) / n)) : null;
};
export const hellinger = (p: number[], q: number[]) =>
  Math.hypot(...p.map((v, i) => Math.sqrt(v) - Math.sqrt(q[i]))) / Math.SQRT2;
export const jsDistance = (p: number[], q: number[]) => {
  const kl = (a: number[], m: number[]) =>
    sum(a.map((v, i) => (v > 0 ? v * Math.log2(v / m[i]) : 0)));
  const m = p.map((v, i) => (v + q[i]) / 2);
  return Math.sqrt(Math.max(0, (kl(p, m) + kl(q, m)) / 2));
};
export const dtw = (x: number[], y: number[], band: number) => {
  let row = [0, ...y.map(() => Infinity)];
  for (let i = 1; i <= x.length; i++) {
    const next = [Infinity];
    for (let j = 1; j <= y.length; j++) {
      next[j] =
        Math.abs(i - j) <= band
          ? Math.abs(x[i - 1] - y[j - 1]) +
            Math.min(row[j - 1], row[j], next[j - 1])
          : Infinity;
    }
    row = next;
  }
  return row[y.length];
};

const vectorDemo = (
  id: string,
  title: string,
  f: (x: number[], y: number[]) => number | null,
  example: { input: number[]; value: number },
) =>
  sequence(
    id,
    title,
    twoVectors,
    [],
    (input) => {
      const s = parts(input, 2);
      if (!s) return none("need two vectors of equal length");
      return { value: f(s[0], s[1]), vars: { x: show(s[0]), y: show(s[1]) } };
    },
    example,
  );

const massDemo = (
  id: string,
  title: string,
  f: (p: number[], q: number[]) => number,
  example: { input: number[]; value: number },
) =>
  sequence(
    id,
    title,
    twoVectors,
    [],
    (input) => {
      const s = parts(input, 2);
      const p = s && normalise(s[0]);
      const q = s && normalise(s[1]);
      if (!p || !q)
        return none("need two non-negative vectors with positive sums");
      return { value: f(p, q), vars: { p: show(p), q: show(q) } };
    },
    example,
  );

const width = param(
  "d",
  "Δ",
  "Bin width",
  1,
  [0.1, 100, 0.1],
  "price units",
  "Distance between adjacent bin centres",
  "scales the result proportionally",
);

const profile = (input: number[]) => {
  const s = parts(input, 2);
  const p = s && normalise(s[0]);
  const q = s && normalise(s[1]);
  return p && q ? { a: s![0], b: s![1], p, q } : null;
};

const demoState = sequence(
  "geometry/state-vector",
  "Causal standardization of one state component",
  "Past values of one component, then the current value last",
  [],
  (input) => {
    if (input.length < 3) return none("need at least two past values");
    const past = input.slice(0, -1);
    const m = mean(past);
    const sd = Math.sqrt(
      sum(past.map((v) => (v - m) ** 2)) / (past.length - 1),
    );
    if (!sd) return none("past values are constant");
    return {
      value: (input[input.length - 1] - m) / sd,
      vars: { "past mean": m, "past sd": sd },
    };
  },
  { input: [8, 10, 12, 16], value: 3 },
);

const demoMahalanobis = sequence(
  "geometry/mahalanobis-distance",
  "Mahalanobis distance in two dimensions",
  "x1, x2, y1, y2",
  [
    param(
      "s1",
      "σ₁",
      "Scale of component 1",
      2,
      [0.1, 100, 0.1],
      "units",
      "Standard deviation of component 1",
      "discounts differences in component 1",
    ),
    param(
      "s2",
      "σ₂",
      "Scale of component 2",
      1,
      [0.1, 100, 0.1],
      "units",
      "Standard deviation of component 2",
      "discounts differences in component 2",
    ),
    param(
      "r",
      "r",
      "Correlation",
      0.5,
      [-0.95, 0.95, 0.05],
      "",
      "Correlation of the two components",
      "discounts joint moves of equal sign",
    ),
  ],
  (input, p) => {
    if (input.length !== 4 || Math.abs(p.r) >= 1) return none();
    const a = (input[0] - input[2]) / p.s1;
    const b = (input[1] - input[3]) / p.s2;
    const q = (a * a - 2 * p.r * a * b + b * b) / (1 - p.r * p.r);
    return { value: Math.sqrt(q), vars: { z1: a, z2: b, "d²": q } };
  },
  {
    input: [2, 1, 0, 0],
    params: { s1: 2, s2: 1, r: 0.5 },
    value: Math.sqrt(4 / 3),
  },
);

const demoWasserstein = sequence(
  "geometry/wasserstein-distance",
  "Wasserstein-1 distance of two ordered profiles",
  twoProfiles,
  [width],
  (input, p) => {
    const s = profile(input);
    if (!s) return none("need two non-negative profiles with positive mass");
    return {
      value: wasserstein1(s.p, s.q, p.d),
      vars: { "P−Q": show(flux(s.p, s.q)) },
    };
  },
  { input: [6, 2, 2, 2, 2, 6], params: { d: 1 }, value: 0.8 },
);

const demoDtw = sequence(
  "geometry/dynamic-time-warping",
  "Dynamic time warping with a band",
  twoVectors,
  [
    param(
      "r",
      "r",
      "Band radius",
      2,
      [0, 100, 1],
      "steps",
      "Largest index offset that may be matched",
      "allows more warping at more cost",
    ),
  ],
  (input, p) => {
    const s = parts(input, 2);
    if (!s) return none("need two series of equal length");
    const d = dtw(s[0], s[1], p.r);
    return { value: d, vars: { "lock-step L1": manhattan(s[0], s[1]) } };
  },
  { input: [1, 3, 4, 4, 1, 1, 3, 4], params: { r: 2 }, value: 0 },
);

const step = param(
  "dt",
  "Δ",
  "Spacing",
  1,
  [0.1, 3600, 0.1],
  "s",
  "Time between consecutive states",
  "lowers velocity and acceleration",
);

const demoVelocity = sequence(
  "geometry/state-velocity",
  "State velocity of one component",
  "Equally spaced values of one normalised component",
  [step],
  (input, p) => {
    if (input.length < 2) return none("need two states");
    const series = input.map((v, i) => (i ? (v - input[i - 1]) / p.dt : null));
    return {
      value: series[series.length - 1],
      vars: { "Δ (s)": p.dt },
      series,
    };
  },
  { input: [0, 1, 3, 3.5], params: { dt: 0.5 }, value: 1 },
);

const demoAcceleration = sequence(
  "geometry/state-acceleration",
  "State acceleration of one component",
  "Equally spaced values of one normalised component",
  [step],
  (input, p) => {
    if (input.length < 3) return none("need three states");
    const series = input.map((v, i) =>
      i > 1 ? (v - 2 * input[i - 1] + input[i - 2]) / p.dt ** 2 : null,
    );
    return {
      value: series[series.length - 1],
      vars: { "Δ (s)": p.dt },
      series,
    };
  },
  { input: [0, 1, 3, 3.5], params: { dt: 0.5 }, value: -6 },
);

const demoTransport = sequence(
  "geometry/profile-transport",
  "Boundary flux of the optimal transport plan",
  twoProfiles,
  [width],
  (input, p) => {
    const s = profile(input);
    if (!s) return none("need two non-negative profiles with positive mass");
    const f = flux(s.p, s.q);
    return {
      value: p.d * sum(f),
      vars: { flux: show(f), W1: wasserstein1(s.p, s.q, p.d) },
      series: f,
    };
  },
  { input: [6, 2, 2, 2, 2, 6], params: { d: 1 }, value: 0.8 },
);

const demoMigration = sequence(
  "geometry/liquidity-migration",
  "Signed migration between removed and added depth",
  "Depth per absolute price bin before, then after",
  [width],
  (input, p) => {
    const s = parts(input, 2);
    if (!s) return none("need two profiles of equal length");
    const removed = s[0].map((v, i) => Math.max(v - s[1][i], 0));
    const added = s[0].map((v, i) => Math.max(s[1][i] - v, 0));
    const r = normalise(removed);
    const a = normalise(added);
    const vars = {
      removed: sum(removed),
      added: sum(added),
      "matched mass": Math.min(sum(removed), sum(added)),
    };
    if (!r || !a) return { value: null, vars };
    const bins = (x: number[]) => sum(x.map((v, i) => v * i * p.d));
    return {
      value: bins(a) - bins(r),
      vars: { ...vars, "W1 removed→added": wasserstein1(r, a, p.d) },
    };
  },
  { input: [5, 3, 1, 0, 1, 3, 1, 4], params: { d: 1 }, value: 3 },
);

const demoShapeMass = sequence(
  "geometry/shape-mass-decomposition",
  "Shape distance and mass change",
  twoProfiles,
  [width],
  (input, p) => {
    const s = profile(input);
    if (!s) return none("need two non-negative profiles with positive mass");
    return {
      value: Math.log(sum(s.b) / sum(s.a)),
      vars: {
        "M before": sum(s.a),
        "M after": sum(s.b),
        "shape W1": wasserstein1(s.p, s.q, p.d),
      },
    };
  },
  { input: [6, 2, 0, 3, 1, 0], params: { d: 1 }, value: Math.log(0.5) },
);

const demoPersistence = sequence(
  "geometry/state-persistence",
  "Persistence of a state around its anchor",
  "One normalised state component, oldest first",
  [
    param(
      "e",
      "ε",
      "Tolerance",
      0.5,
      [0, 100, 0.1],
      "normalised units",
      "Largest distance from the anchor that counts as unchanged",
      "lengthens episodes",
    ),
  ],
  (input, p) => {
    if (!input.length) return none();
    let anchor = 0;
    const series = input.map((v, i) => {
      if (Math.abs(v - input[anchor]) > p.e) anchor = i;
      return i - anchor;
    });
    return {
      value: series[series.length - 1],
      vars: { "anchor index": anchor + 1, "anchor value": input[anchor] },
      series,
    };
  },
  { input: [0, 0.2, 0.4, 1.2, 1.1, 1.5], params: { e: 0.5 }, value: 2 },
);

const demoReturn = sequence(
  "geometry/state-recurrence",
  "Time since the state was last seen",
  "One normalised state component, oldest first",
  [
    param(
      "e",
      "ε",
      "Tolerance",
      0.25,
      [0, 100, 0.05],
      "normalised units",
      "Largest distance counted as a return",
      "finds returns sooner",
    ),
    param(
      "w",
      "w",
      "Excluded lags",
      1,
      [0, 1000, 1],
      "steps",
      "Recent states that cannot count",
      "removes trivial autocorrelation",
    ),
  ],
  (input, p) => {
    if (!input.length) return none();
    const n = input.length - 1;
    for (let lag = p.w + 1; lag <= n; lag++)
      if (Math.abs(input[n] - input[n - lag]) <= p.e)
        return { value: lag, vars: { "matched index": n - lag + 1 } };
    return none("no earlier state within tolerance");
  },
  { input: [1, 3, 2, 5, 1.1], params: { e: 0.25, w: 1 }, value: 4 },
);

export const distanceDemos = [
  demoState,
  vectorDemo("geometry/euclidean-distance", "Euclidean distance", euclid, {
    input: [1, 2, 3, 4, 6, 3],
    value: 5,
  }),
  vectorDemo("geometry/manhattan-distance", "Manhattan distance", manhattan, {
    input: [1, 2, 3, 4, 6, 3],
    value: 7,
  }),
  vectorDemo("geometry/cosine-similarity", "Cosine similarity", cosine, {
    input: [3, 4, 4, 3],
    value: 0.96,
  }),
  demoMahalanobis,
  demoWasserstein,
  massDemo("geometry/hellinger-distance", "Hellinger distance", hellinger, {
    input: [1, 0, 0, 1],
    value: 1,
  }),
  massDemo(
    "geometry/jensen-shannon-distance",
    "Jensen–Shannon distance",
    jsDistance,
    { input: [1, 0, 0, 1], value: 1 },
  ),
  demoDtw,
  demoVelocity,
  demoAcceleration,
  demoTransport,
  demoMigration,
  demoShapeMass,
  demoPersistence,
  demoReturn,
];
