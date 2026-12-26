// Footprint demonstrations: distributional summaries, previous-bar change and
// EWMA local windows around the close. Website code, not the Rust engine.
import type { ParamSpec } from "../../sampling/types";
import { ladder, perLevel } from "../footprint";
import type { Demo, Level, Params, Profile } from "../types";

type Result = ReturnType<Extract<Demo, { kind: "spatial" }>["compute"]>;

const param = (
  key: string,
  symbol: string,
  label: string,
  type: "integer" | "number",
  min: number,
  max: number,
  step: number,
  value: number,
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
  default: value,
  unit,
  meaning,
  raising,
});

const K = param(
  "k",
  "k",
  "Window half-width",
  "integer",
  1,
  20,
  1,
  3,
  "levels",
  "Levels taken on each side of the close level.",
  "Includes more distant levels.",
);
const EPS = param(
  "eps",
  "ε",
  "Denominator guard",
  "number",
  0,
  10,
  0.01,
  0,
  "volume",
  "Added to the denominator; 0 leaves an empty denominator undefined.",
  "Shrinks the ratio.",
);
const Q = param(
  "q",
  "q",
  "Percentile level",
  "number",
  0.5,
  0.99,
  0.01,
  0.9,
  "fraction",
  "Nearest-rank quantile used as the threshold.",
  "Raises the threshold.",
);
const LO = param(
  "lo",
  "q_lo",
  "Lower quantile",
  "number",
  0.01,
  0.49,
  0.01,
  0.1,
  "fraction",
  "Lower end of the span.",
  "Narrows the span.",
);
const HI = param(
  "hi",
  "q_hi",
  "Upper quantile",
  "number",
  0.51,
  0.99,
  0.01,
  0.9,
  "fraction",
  "Upper end of the span.",
  "Widens the span.",
);
const HALF = param(
  "half",
  "h",
  "Half-life",
  "number",
  0.5,
  100,
  0.5,
  1,
  "bars",
  "Number of bars after which a bar's weight halves.",
  "Forgets more slowly.",
);

// ---- numerical helpers
const sum = (x: number[]) => x.reduce((a, b) => a + b, 0);
const ratio = (a: number, b: number) => (b === 0 ? null : a / b);
const vol = (l: Level) => l.buy + l.sell;
const delta = (l: Level) => l.buy - l.sell;
const two = (l: Level) => Math.min(l.buy, l.sell);
const absDelta = (l: Level) => Math.abs(delta(l));

export function entropy(mass: number[]): number | null {
  const total = sum(mass);
  if (total === 0) return null;
  return -sum(mass.map((m) => (m > 0 ? (m / total) * Math.log(m / total) : 0)));
}
export function gini(x: number[]): number | null {
  const total = sum(x);
  if (total === 0) return null;
  const sorted = [...x].sort((a, b) => a - b);
  const n = x.length;
  return sum(sorted.map((v, i) => (2 * (i + 1) - n - 1) * v)) / (n * total);
}
export const hhi = (x: number[]) =>
  ratio(sum(x.map((v) => v * v)), sum(x) ** 2);
/** Nearest-rank (inverse empirical CDF) quantile of a non-empty list. */
export function nearestRank(x: number[], q: number) {
  const sorted = [...x].sort((a, b) => a - b);
  return sorted[Math.max(0, Math.ceil(q * x.length - 1e-9) - 1)];
}
/** First price at which the cumulative share of mass reaches q. */
function priceQuantile(levels: Level[], mass: (l: Level) => number, q: number) {
  const sorted = [...levels].sort((a, b) => a.price - b.price);
  const total = sum(sorted.map(mass));
  if (total === 0) return null;
  let running = 0;
  for (const level of sorted) {
    running += mass(level);
    if (running >= q * total - 1e-9 * total) return level.price;
  }
  return sorted[sorted.length - 1].price;
}

// ---- demonstrations on one bar's footprint
const bar: Profile = {
  close: 102,
  levels: [
    { price: 100, buy: 2, sell: 6 },
    { price: 101, buy: 5, sell: 5 },
    { price: 102, buy: 14, sell: 6 },
    { price: 103, buy: 0, sell: 0 },
    { price: 104, buy: 2, sell: 0 },
  ],
};

function spatial(
  slug: string,
  title: string,
  params: ParamSpec[],
  compute: (profile: Profile, params: Params) => Result,
  profile: Profile,
  value: number | null,
  values: Params = Object.fromEntries(params.map((p) => [p.key, p.default])),
): Demo {
  return {
    kind: "spatial",
    id: `footprint/${slug}`,
    title,
    params,
    compute,
    example: { profile, params: values, value },
  };
}

function entropyDemo(mass: (l: Level) => number) {
  return ({ levels }: Profile): Result => {
    const x = levels.map(mass);
    const total = sum(x);
    const h = entropy(x);
    return {
      value: h,
      vars: {
        total,
        levels: x.length,
        normalized: h === null || x.length < 2 ? null : h / Math.log(x.length),
      },
      perLevel: x.map((v) => ratio(v, total)),
    };
  };
}
function signEntropy({ levels }: Profile): Result {
  const up = levels.filter((l) => delta(l) > 0).length;
  const down = levels.filter((l) => delta(l) < 0).length;
  const n = levels.length;
  const term = (p: number) => (p > 0 ? -p * Math.log(p) : 0);
  const original = n === 0 ? null : term(up / n) + term(down / n);
  return {
    value: original,
    vars: {
      positive: up,
      negative: down,
      levels: n,
      conditional: entropy([up, down]),
    },
    perLevel: levels.map((l) => Math.sign(delta(l))),
  };
}
function giniDemo(mass: (l: Level) => number) {
  return ({ levels }: Profile): Result => {
    const x = levels.map(mass);
    const g = gini(x);
    return {
      value: g,
      vars: {
        total: sum(x),
        levels: x.length,
        rescaled:
          g === null || x.length < 2 ? null : (g * x.length) / (x.length - 1),
      },
      perLevel: x,
    };
  };
}
function hhiDemo(mass: (l: Level) => number) {
  return ({ levels }: Profile): Result => {
    const x = levels.map(mass);
    const h = hhi(x);
    return {
      value: h,
      vars: { total: sum(x), effectiveLevels: h === null ? null : 1 / h },
      perLevel: x.map((v) => ratio(v, sum(x))),
    };
  };
}
function spanDemo(mass: (l: Level) => number) {
  return ({ levels }: Profile, { lo, hi }: Params): Result => {
    const low = priceQuantile(levels, mass, lo);
    const high = priceQuantile(levels, mass, hi);
    return {
      value: low === null || high === null ? null : high - low,
      vars: { low, high },
      perLevel: levels.map(mass),
    };
  };
}
function nodeCount({ levels }: Profile, { q }: Params): Result {
  const x = levels.map(vol);
  if (sum(x) === 0) return { value: null, vars: { threshold: null } };
  const threshold = nearestRank(x, q);
  return {
    value: x.filter((v) => v >= threshold).length,
    vars: { threshold, levels: x.length },
    perLevel: x.map((v) => (v >= threshold ? 1 : 0)),
  };
}

/** Evaluates on the contiguous ladder, whatever rows the profile lists. */
const onLadder =
  (compute: (profile: Profile, params: Params) => Result) =>
  (profile: Profile, params: Params): Result => {
    const rows = ladder(profile.levels);
    const result = compute({ ...profile, levels: rows }, params);
    const byRow = result.perLevel;
    return {
      ...result,
      perLevel: byRow && perLevel(profile, rows, (_, i) => byRow[i]),
    };
  };

const perBar: Demo[] = [
  spatial(
    "entropy-of-volume-across-levels",
    "Volume entropy",
    [],
    entropyDemo(vol),
    bar,
    1.164822,
  ),
  spatial(
    "entropy-of-absolute-delta-across-levels",
    "Absolute-delta entropy",
    [],
    entropyDemo(absDelta),
    bar,
    0.9557,
  ),
  spatial(
    "entropy-of-delta-signs-across-levels",
    "Delta-sign entropy",
    [],
    signEntropy,
    bar,
    0.688404,
  ),
  spatial(
    "gini-coefficient-of-per-level-volume",
    "Volume Gini",
    [],
    giniDemo(vol),
    bar,
    0.48,
  ),
  spatial(
    "gini-coefficient-of-absolute-delta",
    "Absolute-delta Gini",
    [],
    giniDemo(absDelta),
    bar,
    0.571429,
  ),
  spatial(
    "herfindahl-index-of-volume-shares",
    "Volume HHI",
    [],
    hhiDemo(vol),
    bar,
    0.355,
  ),
  spatial(
    "herfindahl-index-of-absolute-delta-shares",
    "Absolute-delta HHI",
    [],
    hhiDemo(absDelta),
    bar,
    0.428571,
  ),
  spatial(
    "quantile-span-of-volume-profile-10-90",
    "Volume quantile span",
    [LO, HI],
    spanDemo(vol),
    bar,
    2,
  ),
  spatial(
    "quantile-span-of-absolute-delta-profile",
    "Absolute-delta quantile span",
    [LO, HI],
    spanDemo(absDelta),
    bar,
    4,
  ),
  spatial(
    "interquartile-width-of-activity-25-75",
    "Interquartile width",
    [
      { ...LO, default: 0.25 },
      { ...HI, default: 0.75 },
    ],
    spanDemo(vol),
    bar,
    1,
  ),
  spatial(
    "node-count-above-percentile-threshold",
    "Node count",
    [Q],
    nodeCount,
    bar,
    1,
  ),
];
const distributional: Demo[] = perBar.map((d) =>
  d.kind === "spatial" ? { ...d, compute: onLadder(d.compute) } : d,
);

// ---- demonstrations comparing the current bar with the previous one
/** Splits a flat input into equal parts; null when it cannot be split. */
function parts(input: number[], count: number) {
  if (input.length === 0 || input.length % count !== 0) return null;
  const size = input.length / count;
  return Array.from({ length: count }, (_, i) =>
    input.slice(i * size, (i + 1) * size),
  );
}
type SeqResult = ReturnType<Extract<Demo, { kind: "sequence" }>["compute"]>;
function sequence(
  slug: string,
  title: string,
  inputLabel: string,
  params: ParamSpec[],
  compute: (input: number[], params: Params) => SeqResult,
  input: number[],
  value: number | null,
): Demo {
  return {
    kind: "sequence",
    id: `footprint/${slug}`,
    title,
    inputLabel,
    params,
    compute,
    example: {
      input,
      params: Object.fromEntries(params.map((p) => [p.key, p.default])),
      value,
    },
  };
}
function pair(
  f: (previous: number[], current: number[]) => SeqResult,
): (input: number[]) => SeqResult {
  return (input) => {
    const p = parts(input, 2);
    return p
      ? f(p[0], p[1])
      : { value: null, vars: { error: "unequal halves" } };
  };
}
const prevVolume = [6, 8, 8, 0];
const curVolume = [4, 6, 12, 6];
const prevDelta = [-2, 0, 4, 0];
const curDelta = [-2, 0, 6, 4];
const volumes = [...prevVolume, ...curVolume];
const deltas = [...prevDelta, ...curDelta];
const volumeLabel = "Volume per price: previous bar, then current bar";
const deltaLabel = "Delta per price: previous bar, then current bar";

const difference = (a: number[], b: number[]) => b.map((v, i) => v - a[i]);
const l1 = pair((a, b) => {
  const d = difference(a, b);
  const value = sum(d.map(Math.abs));
  return {
    value,
    vars: {
      previousTotal: sum(a),
      currentTotal: sum(b),
      symmetric: ratio(value, sum(a) + sum(b)),
    },
    series: d,
  };
});
const l2 = pair((a, b) => {
  const d = difference(a, b);
  return { value: Math.sqrt(sum(d.map((v) => v * v))), vars: {}, series: d };
});
const cosine = pair((a, b) => {
  const dot = sum(a.map((v, i) => v * b[i]));
  const na = sum(a.map((v) => v * v));
  const nb = sum(b.map((v) => v * v));
  return {
    value: ratio(dot, Math.sqrt(na * nb)),
    vars: { dot, previousSquares: na, currentSquares: nb },
  };
});
const totalDeltaChange = pair((a, b) => ({
  value: sum(b) - sum(a),
  vars: { previousTotal: sum(a), currentTotal: sum(b) },
}));
const concentrationChange = pair((a, b) => {
  const c = (x: number[]) =>
    ratio(Math.max(...x.map(Math.abs)), sum(x.map(Math.abs)));
  const previous = c(a);
  const current = c(b);
  return {
    value: previous === null || current === null ? null : current - previous,
    vars: { previous, current },
  };
});
/** Largest level; ties go to the level nearest the close, then the lower one. */
const wall = (x: number[], close: number) => {
  if (sum(x) === 0) return null;
  const top = Math.max(...x);
  return x
    .map((_, i) => i)
    .filter((i) => x[i] === top)
    .sort((a, b) => Math.abs(a - close) - Math.abs(b - close) || a - b)[0];
};
const wallLocation = (input: number[], p: Params) =>
  pair((a, b) => {
    const previous = wall(a, p.cprev);
    const current = wall(b, p.ccur);
    return {
      value: previous === null || current === null ? null : current - previous,
      vars: { previousIndex: previous, currentIndex: current },
    };
  })(input);
const closeIndex = (key: string, symbol: string, bar: string, value: number) =>
  param(
    key,
    symbol,
    `${bar} close level`,
    "integer",
    0,
    40,
    1,
    value,
    "index",
    `Position of the ${bar.toLowerCase()} close; used only to break ties.`,
    "Moves the reference for tied maxima upward.",
  );
const wallStrength = pair((a, b) => ({
  value: Math.max(...b) - Math.max(...a),
  vars: {
    previousMax: Math.max(...a),
    currentMax: Math.max(...b),
    previousShare: ratio(Math.max(...a), sum(a)),
    currentShare: ratio(Math.max(...b), sum(b)),
  },
}));
function absorptionChange(input: number[]): SeqResult {
  const p = parts(input, 4);
  if (!p) return { value: null, vars: { error: "needs four equal parts" } };
  const r = (buy: number[], sell: number[]) =>
    ratio(sum(buy.map((v, i) => Math.min(v, sell[i]))), sum(buy) + sum(sell));
  const previous = r(p[0], p[1]);
  const current = r(p[2], p[3]);
  return {
    value: previous === null || current === null ? null : current - previous,
    vars: { previous, current },
  };
}
const churn = pair((a, b) => {
  const change = sum(difference(a, b).map(Math.abs));
  const share =
    sum(a) === 0 || sum(b) === 0
      ? null
      : 0.5 * sum(b.map((v, i) => Math.abs(v / sum(b) - a[i] / sum(a))));
  return {
    value: ratio(change, sum(b)),
    vars: { l1: change, currentTotal: sum(b), shapeChurn: share },
  };
});

const change: Demo[] = [
  sequence(
    "l1-distance-between-volume-profiles",
    "Volume L1 distance",
    volumeLabel,
    [],
    l1,
    volumes,
    14,
  ),
  sequence(
    "l2-distance-between-volume-profiles",
    "Volume L2 distance",
    volumeLabel,
    [],
    l2,
    volumes,
    7.745967,
  ),
  sequence(
    "cosine-similarity-of-volume-profiles",
    "Volume cosine similarity",
    volumeLabel,
    [],
    cosine,
    volumes,
    0.861277,
  ),
  sequence(
    "cosine-similarity-of-delta-profiles",
    "Delta cosine similarity",
    deltaLabel,
    [],
    cosine,
    deltas,
    0.83666,
  ),
  sequence(
    "change-in-total-delta",
    "Change in total delta",
    deltaLabel,
    [],
    totalDeltaChange,
    deltas,
    6,
  ),
  sequence(
    "change-in-delta-concentration",
    "Change in delta concentration",
    deltaLabel,
    [],
    concentrationChange,
    deltas,
    -0.166667,
  ),
  sequence(
    "change-in-wall-location",
    "Change in wall location",
    volumeLabel,
    [
      closeIndex("cprev", "c_{t-1}", "Previous", 1),
      closeIndex("ccur", "c_t", "Current", 2),
    ],
    wallLocation,
    volumes,
    1,
  ),
  sequence(
    "change-in-wall-strength",
    "Change in wall strength",
    volumeLabel,
    [],
    wallStrength,
    volumes,
    4,
  ),
  sequence(
    "change-in-absorption-ratio",
    "Change in absorption ratio",
    "Previous buys, previous sells, current buys, current sells",
    [],
    absorptionChange,
    [2, 4, 6, 0, 4, 4, 2, 0, 1, 3, 9, 5, 3, 3, 3, 1],
    -0.077922,
  ),
  sequence(
    "profile-churn-score",
    "Profile churn",
    volumeLabel,
    [],
    churn,
    volumes,
    0.5,
  ),
];

// ---- EWMA state and local windows
const SEED = param(
  "seed",
  "s",
  "Start (0 zero, 1 first bar)",
  "integer",
  0,
  1,
  1,
  0,
  "flag",
  "0 is the canonical zero start; 1 is the first-bar-seeded variant.",
  "Gives the first bar full weight.",
);
function memory(input: number[], { half, seed }: Params): SeqResult {
  const lambda = 1 - 2 ** (-1 / half);
  const seeded = seed === 1;
  let state = seeded ? (input[0] ?? 0) : 0;
  const series = input.map((v) => (state = (1 - lambda) * state + lambda * v));
  // Total weight on observed bars; the seeded start already sums to one.
  const weight = seeded ? 1 : 1 - (1 - lambda) ** input.length;
  return {
    value: input.length ? state : null,
    vars: { lambda, weight, corrected: ratio(state, weight) },
    series,
  };
}

/** The window as a dense list of 2k+1 levels; absent prices are zero. */
function windowOf({ levels, close }: Profile, k: number) {
  const byPrice = new Map(levels.map((l) => [l.price, l]));
  return Array.from({ length: 2 * k + 1 }, (_, j) => {
    const price = close - k + j;
    return byPrice.get(price) ?? { price, buy: 0, sell: 0 };
  });
}
type Sides = { all: Level[]; above: Level[]; below: Level[]; close: number };
function local(k: number, profile: Profile): Sides {
  const all = windowOf(profile, k);
  return {
    all,
    above: all.slice(k + 1),
    below: all.slice(0, k),
    close: profile.close,
  };
}
const total = (levels: Level[], f: (l: Level) => number) => sum(levels.map(f));

function localSum(f: (l: Level) => number) {
  return (profile: Profile, { k }: Params): Result => {
    const w = local(k, profile);
    return {
      value: total(w.all, f),
      vars: {
        above: total(w.above, f),
        atClose: f(w.all[k]),
        below: total(w.below, f),
      },
      perLevel: profile.levels.map((l) =>
        Math.abs(l.price - profile.close) <= k ? f(l) : null,
      ),
    };
  };
}
function sideValue(
  f: (w: Sides, p: Params) => [number | null, Result["vars"]],
) {
  return (profile: Profile, params: Params): Result => {
    const [value, vars] = f(local(params.k, profile), params);
    return { value, vars };
  };
}
/** Nearest of the levels holding the largest volume; null if the side is empty. */
function strongest(levels: Level[], close: number) {
  const max = Math.max(...levels.map(vol));
  if (max === 0) return null;
  return Math.min(
    ...levels
      .filter((l) => vol(l) === max)
      .map((l) => Math.abs(l.price - close)),
  );
}
function nearest(levels: Level[], close: number, keep: (l: Level) => boolean) {
  const found = levels.filter(keep).map((l) => Math.abs(l.price - close));
  return found.length ? Math.min(...found) : null;
}

const window_: Profile = {
  close: 103,
  levels: [
    { price: 100, buy: 2, sell: 8 },
    { price: 101, buy: 1, sell: 1 },
    { price: 102, buy: 3, sell: 3 },
    { price: 103, buy: 5, sell: 3 },
    { price: 104, buy: 0, sell: 0 },
    { price: 105, buy: 10, sell: 4 },
    { price: 106, buy: 5, sell: 3 },
    { price: 107, buy: 9, sell: 9 },
  ],
};
const at = (
  slug: string,
  title: string,
  compute: (profile: Profile, params: Params) => Result,
  value: number | null,
  extra: ParamSpec[] = [],
) => spatial(slug, title, [K, ...extra], compute, window_, value);

const locals: Demo[] = [
  sequence(
    "local-window-state",
    "EWMA of one price level",
    "Volume traded at one price, one entry per bar",
    [HALF, SEED],
    memory,
    [8, 0, 0, 4],
    2.5,
  ),
  at("local-total-ewma-volume", "Local EWMA volume", localSum(vol), 48),
  at(
    "local-ewma-bid-volume",
    "Local EWMA bid volume",
    localSum((l) => l.sell),
    22,
  ),
  at(
    "local-ewma-ask-volume",
    "Local EWMA ask volume",
    localSum((l) => l.buy),
    26,
  ),
  at("local-total-ewma-delta", "Local EWMA delta", localSum(delta), 4),
  at(
    "local-total-ewma-absolute-delta",
    "Local EWMA absolute delta",
    localSum(absDelta),
    16,
  ),
  at(
    "local-ewma-tick-count",
    "Local EWMA tick count (bars: counts by side)",
    localSum(vol),
    48,
  ),
  at(
    "local-ewma-uptick-count",
    "Local EWMA uptick count (buy bar = uptick count)",
    localSum((l) => l.buy),
    26,
  ),
  at(
    "local-ewma-downtick-count",
    "Local EWMA downtick count (sell bar = downtick count)",
    localSum((l) => l.sell),
    22,
  ),
  at(
    "local-ewma-ask-volume-above-close",
    "Resistance mass",
    sideValue((w) => [total(w.above, (l) => l.buy), {}]),
    15,
  ),
  at(
    "local-ewma-bid-volume-below-close",
    "Support mass",
    sideValue((w) => [total(w.below, (l) => l.sell), {}]),
    12,
  ),
  at(
    "local-resistance-support-mass-ratio",
    "Resistance/support ratio",
    sideValue((w, { eps }) => {
      const r = total(w.above, (l) => l.buy);
      const s = total(w.below, (l) => l.sell);
      return [
        ratio(r, s + eps),
        { resistance: r, support: s, normalized: ratio(r - s, r + s) },
      ];
    }),
    1.25,
    [EPS],
  ),
  at(
    "local-resistance-minus-support-mass",
    "Resistance minus support",
    sideValue((w) => {
      const r = total(w.above, (l) => l.buy);
      const s = total(w.below, (l) => l.sell);
      return [r - s, { resistance: r, support: s }];
    }),
    3,
  ),
  at(
    "local-ewma-delta-above-close",
    "EWMA delta above close",
    sideValue((w) => [total(w.above, delta), {}]),
    8,
  ),
  at(
    "local-ewma-delta-below-close",
    "EWMA delta below close",
    sideValue((w) => [total(w.below, delta), {}]),
    -6,
  ),
  at(
    "local-delta-asymmetry-above-below",
    "Delta asymmetry",
    sideValue((w) => {
      const above = total(w.above, delta);
      const below = total(w.below, delta);
      return [above - below, { above, below }];
    }),
    14,
  ),
  at(
    "local-fraction-of-buy-dominant-levels-above-close",
    "Buy-dominant fraction above",
    sideValue((w) => {
      const count = w.above.filter((l) => delta(l) > 0).length;
      return [count / w.above.length, { count, levels: w.above.length }];
    }),
    0.666667,
  ),
  at(
    "local-fraction-of-sell-dominant-levels-below-close",
    "Sell-dominant fraction below",
    sideValue((w) => {
      const count = w.below.filter((l) => delta(l) < 0).length;
      return [count / w.below.length, { count, levels: w.below.length }];
    }),
    0.333333,
  ),
  at(
    "local-nearest-ewma-liquidity-wall-distance-above-close",
    "Wall distance above",
    sideValue((w) => [
      strongest(w.above, w.close),
      { max: Math.max(...w.above.map(vol)) },
    ]),
    2,
  ),
  at(
    "local-nearest-ewma-liquidity-wall-distance-below-close",
    "Wall distance below",
    sideValue((w) => [
      strongest(w.below, w.close),
      { max: Math.max(...w.below.map(vol)) },
    ]),
    3,
  ),
  at(
    "local-strength-of-nearest-wall-above-close",
    "Wall strength above",
    sideValue((w) => [
      Math.max(...w.above.map(vol)),
      { distance: strongest(w.above, w.close) },
    ]),
    14,
  ),
  at(
    "local-strength-of-nearest-wall-below-close",
    "Wall strength below",
    sideValue((w) => [
      Math.max(...w.below.map(vol)),
      { distance: strongest(w.below, w.close) },
    ]),
    10,
  ),
  at(
    "local-difference-in-wall-strengths-above-below",
    "Wall strength difference",
    sideValue((w) => {
      const above = Math.max(...w.above.map(vol));
      const below = Math.max(...w.below.map(vol));
      return [above - below, { above, below }];
    }),
    4,
  ),
  at(
    "local-distance-to-nearest-ask-dominant-wall-above-close",
    "Buy-dominant level above",
    sideValue((w) => [nearest(w.above, w.close, (l) => delta(l) > 0), {}]),
    2,
  ),
  at(
    "local-distance-to-nearest-bid-dominant-wall-below-close",
    "Sell-dominant level below",
    sideValue((w) => [nearest(w.below, w.close, (l) => delta(l) < 0), {}]),
    3,
  ),
  at(
    "local-wall-dominance-ratio",
    "Wall dominance ratio",
    sideValue((w) => {
      const max = Math.max(...w.all.map(vol));
      const mean = total(w.all, vol) / w.all.length;
      return [
        ratio(max, mean),
        { max, mean, concentration: ratio(max, total(w.all, vol)) },
      ];
    }),
    2.041667,
  ),
  at("local-ewma-absorption", "Local EWMA absorption", localSum(two), 16),
  at(
    "local-absorption-above-close",
    "Absorption above",
    sideValue((w) => [total(w.above, two), {}]),
    7,
  ),
  at(
    "local-absorption-below-close",
    "Absorption below",
    sideValue((w) => [total(w.below, two), {}]),
    6,
  ),
  at(
    "local-absorption-asymmetry-above-below",
    "Absorption asymmetry",
    sideValue((w) => {
      const above = total(w.above, two);
      const below = total(w.below, two);
      return [above - below, { above, below }];
    }),
    1,
  ),
  at(
    "local-distance-to-nearest-high-absorption-level",
    "Distance to absorption shelf",
    sideValue((w, { q }) => {
      const threshold = nearestRank(w.all.map(two), q);
      const distance = nearest(
        w.all,
        w.close,
        (l) => two(l) > 0 && two(l) >= threshold,
      );
      const strict = nearest(w.all, w.close, (l) => two(l) > threshold);
      return [distance, { threshold, strictRule: strict }];
    }),
    2,
    [Q],
  ),
  at(
    "local-strength-of-nearest-absorption-shelf",
    "Largest local absorption",
    sideValue((w) => {
      const max = Math.max(...w.all.map(two));
      return [
        max,
        {
          distance:
            max > 0 ? nearest(w.all, w.close, (l) => two(l) === max) : null,
        },
      ];
    }),
    4,
  ),
  at(
    "local-absorption-abs-delta-ratio",
    "Absorption to |delta| ratio",
    sideValue((w, { eps }) => {
      const absorption = total(w.all, two);
      const imbalance = total(w.all, absDelta);
      return [
        ratio(absorption, imbalance + eps),
        { absorption, imbalance, volume: total(w.all, vol) },
      ];
    }),
    1,
    [EPS],
  ),
  at(
    "local-absorption-concentration",
    "Absorption concentration",
    sideValue((w) => {
      const max = Math.max(...w.all.map(two));
      const absorption = total(w.all, two);
      return [ratio(max, absorption), { max, absorption }];
    }),
    0.25,
  ),
];

export const demos: Demo[] = [...distributional, ...change, ...locals];
