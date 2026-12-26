// Spatial demonstrations for footprint sections C, D and F: overlap, profile
// shape and close-relative measures over one finished footprint.
import type { Demo, Output, Params, Profile, SpatialDemo } from "../types";
import type { ParamSpec } from "../../sampling/types";

/** Dense ascending price ladder: ticks with no trades are zero rows. */
type Grid = {
  p: number[];
  b: number[];
  s: number[];
  v: number[];
  d: number[];
  a: number[];
  close: number;
  /** Index of the close level; may lie outside the ladder. */
  ic: number;
};

export function grid(profile: Profile): Grid | null {
  // The ladder spans the levels with classified volume, as in ../footprint.
  const traded = profile.levels.filter((l) => l.buy + l.sell > 0);
  const prices = traded.map((l) => l.price);
  if (!prices.length) return null;
  const low = Math.min(...prices);
  const size = Math.max(...prices) - low + 1;
  if (!Number.isSafeInteger(size) || size > 10_000) return null;
  const b: number[] = Array(size).fill(0);
  const s: number[] = Array(size).fill(0);
  for (const level of traded) {
    b[level.price - low] += level.buy;
    s[level.price - low] += level.sell;
  }
  return {
    p: b.map((_, i) => low + i),
    b,
    s,
    v: b.map((x, i) => x + s[i]),
    d: b.map((x, i) => x - s[i]),
    a: b.map((x, i) => Math.min(x, s[i])),
    close: profile.close,
    ic: profile.close - low,
  };
}

const sum = (x: number[]) => x.reduce((t, y) => t + y, 0);
const div = (x: number, y: number) => (y === 0 ? null : x / y);
const pick = (x: number[], keep: (i: number) => boolean) =>
  x.filter((_, i) => keep(i));
const sign = (x: number) => Math.sign(x) + 0;
const near = (g: Grid, k: number) => (i: number) => Math.abs(i - g.ic) <= k;
const extreme = (g: Grid, k: number) => (i: number) =>
  i < k || i >= g.p.length - k;
/** Sum of w over price ticks, divided by the sum of w. */
const com = (g: Grid, w: number[]) =>
  div(sum(w.map((x, i) => x * g.p[i])), sum(w));

/** Lengths of maximal blocks of equal sign; zero is a sign of its own. */
function runs(d: number[]) {
  const out: { sign: number; n: number }[] = [];
  for (const x of d) {
    const last = out[out.length - 1];
    if (last && last.sign === sign(x)) last.n++;
    else out.push({ sign: sign(x), n: 1 });
  }
  return out;
}
const longest = (d: number[], side: number) =>
  Math.max(0, ...runs(d).map((r) => (r.sign === side ? r.n : 0)));

/** Ordinary least squares on centred price: slope and quadratic coefficient. */
function fit(g: Grid, y: number[]) {
  const n = y.length;
  const x = y.map((_, i) => i - (n - 1) / 2);
  const p2 = x.map((u) => u * u - (n * n - 1) / 12);
  return {
    slope:
      n < 2
        ? null
        : div(sum(x.map((u, i) => u * y[i])), sum(x.map((u) => u * u))),
    curvature:
      n < 3
        ? null
        : div(sum(p2.map((u, i) => u * y[i])), sum(p2.map((u) => u * u))),
  };
}
const steps = (x: number[]) => x.slice(1).map((y, i) => y - x[i]);

/** Nearest-rank quantile of all level overlaps, then levels strictly above it. */
function shelves(g: Grid, q: number) {
  const sorted = [...g.a].sort((x, y) => x - y);
  const threshold =
    sorted[Math.max(0, Math.ceil(q * sorted.length - 1e-9) - 1)];
  const set = g.a.flatMap((a, i) => (a > threshold ? [i] : []));
  // Nearest to the close; ties: larger overlap, then lower price.
  const nearest = [...set].sort(
    (i, j) =>
      Math.abs(i - g.ic) - Math.abs(j - g.ic) || g.a[j] - g.a[i] || i - j,
  )[0];
  return { threshold, set, nearest };
}

const window_: ParamSpec = {
  key: "k",
  symbol: "k",
  label: "Window half-width",
  type: "integer",
  min: 0,
  max: 10,
  step: 1,
  default: 1,
  unit: "levels",
  meaning: "Levels on each side of the close level.",
  raising: "Includes more distant levels in the near set.",
};
const ends: ParamSpec = {
  key: "k",
  symbol: "k",
  label: "Extreme depth",
  type: "integer",
  min: 1,
  max: 10,
  step: 1,
  default: 2,
  unit: "levels",
  meaning: "Levels taken from each end of the footprint.",
  raising: "Reaches further from the high and low into the interior.",
};
const quantile: ParamSpec = {
  key: "q",
  symbol: "q",
  label: "Threshold quantile",
  type: "number",
  min: 0,
  max: 1,
  step: 0.05,
  default: 0.7,
  unit: "fraction",
  meaning: "Nearest-rank quantile of level overlap used as threshold.",
  raising: "Keeps fewer levels.",
};
const epsilon: ParamSpec = {
  key: "epsilon",
  symbol: "ε",
  label: "Delta tolerance",
  type: "number",
  min: 0,
  max: 100,
  step: 1,
  default: 5,
  unit: "volume",
  meaning: "A level counts when its absolute delta is strictly smaller.",
  raising: "Admits more one-sided levels.",
};
const tau: ParamSpec = {
  key: "tau",
  symbol: "τ",
  label: "Pressure threshold",
  type: "number",
  min: 0,
  max: 1,
  step: 0.05,
  default: 0.25,
  unit: "ratio",
  meaning: "Absolute extreme pressure must exceed this.",
  raising: "Flags only more one-sided ends.",
};
const distance: ParamSpec = {
  key: "epsP",
  symbol: "ε_p",
  label: "Close distance",
  type: "number",
  min: 0,
  max: 100,
  step: 1,
  default: 2,
  unit: "ticks",
  meaning:
    "Largest distance from the extreme that still counts as holding there.",
  raising: "Turns rejections into acceptances.",
};
const side: ParamSpec = {
  key: "side",
  symbol: "σ",
  label: "Extreme (1 high, 0 low)",
  type: "integer",
  min: 0,
  max: 1,
  step: 1,
  default: 1,
  unit: "",
  meaning: "Which end of the footprint is tested.",
  raising: "Switches from the low to the high.",
};

const rows: [number, number, number][] = [
  [100, 2, 6],
  [101, 5, 5],
  [102, 12, 4],
  [103, 9, 3],
  [104, 1, 7],
  [105, 6, 6],
  [106, 7, 1],
];
const profile = (close = 102): Profile => ({
  levels: rows.map(([price, buy, sell]) => ({ price, buy, sell })),
  close,
});

type Compute = (
  g: Grid,
  params: Params,
) => Output & { perLevel?: (number | null)[] };
function demo(
  slug: string,
  title: string,
  value: number | null,
  compute: Compute,
  params: ParamSpec[] = [],
  values: Params = {},
  close = 102,
): SpatialDemo {
  return {
    kind: "spatial",
    id: `footprint/${slug}`,
    title,
    params,
    compute: (input, p) => {
      const g = grid(input);
      return g ? compute(g, p) : { value: null, vars: {} };
    },
    example: {
      profile: profile(close),
      params: {
        ...Object.fromEntries(params.map((x) => [x.key, x.default])),
        ...values,
      },
      value,
    },
  };
}

function extremePressure(g: Grid, k: number, high: boolean) {
  const keep = (i: number) => (high ? i >= g.p.length - k : i < k);
  const delta = sum(pick(g.d, keep));
  const volume = sum(pick(g.v, keep));
  return { delta, volume, value: div(delta, volume) };
}
function signature(g: Grid, p: Params, accept: boolean) {
  const high = p.side === 1;
  const pressure = extremePressure(g, p.k, high).value;
  const price = high ? g.p[g.p.length - 1] : g.p[0];
  const gap = Math.abs(g.close - price);
  const value =
    pressure === null
      ? null
      : Number(
          Math.abs(pressure) > p.tau && (accept ? gap <= p.epsP : gap > p.epsP),
        );
  return { value, vars: { pressure, extreme: price, distance: gap } };
}
function nearFar(g: Grid, k: number, w: number[]) {
  const inside = sum(pick(w, near(g, k)));
  return { value: inside, vars: { near: inside, far: sum(w) - inside } };
}
function cliff(x: number[]) {
  const gaps = steps(x).map(Math.abs);
  const value = gaps.length ? Math.max(...gaps) : null;
  return {
    value,
    vars: { at_step: value === null ? null : gaps.indexOf(value) + 1 },
  };
}
function roughness(x: number[]) {
  const squares = sum(steps(x).map((y) => y * y));
  return {
    value: div(squares, x.length - 1),
    vars: { sum_squared_steps: squares, steps: x.length - 1 },
  };
}
const split = (g: Grid) => {
  const above = sum(pick(g.a, (i) => i > g.ic));
  const below = sum(pick(g.a, (i) => i < g.ic));
  return { above, below };
};

export const gridDemos: Demo[] = [
  demo("absorption-per-level", "Two-sided volume per level", 4, (g) => ({
    value: g.a[g.ic] ?? null,
    vars: { at_close_level: g.a[g.ic] ?? null, levels: g.a.join(", ") },
    perLevel: g.a,
  })),
  demo("total-absorption", "Total two-sided volume", 22, (g) => ({
    value: sum(g.a),
    vars: { volume: sum(g.v), abs_delta: sum(g.d.map(Math.abs)) },
    perLevel: g.a,
  })),
  demo("absorption-ratio", "Volume overlap ratio", 22 / 74, (g) => {
    const value = div(sum(g.a), sum(g.v));
    return {
      value,
      vars: {
        overlap: sum(g.a),
        volume: sum(g.v),
        mismatch_score: value === null ? null : 2 * value,
      },
    };
  }),
  demo("absorption-concentration", "Overlap concentration", 6 / 22, (g) => ({
    value: div(Math.max(...g.a), sum(g.a)),
    vars: { max_overlap: Math.max(...g.a), total_overlap: sum(g.a) },
    perLevel: g.a,
  })),
  demo(
    "absorption-center-of-mass",
    "Overlap center of mass",
    2262 / 22,
    (g) => {
      const value = com(g, g.a);
      return {
        value,
        vars: {
          total_overlap: sum(g.a),
          close_minus_com: value === null ? null : g.close - value,
        },
        perLevel: g.a,
      };
    },
  ),
  demo(
    "high-volume-but-low-delta-score",
    "Low-delta volume share",
    30 / 74,
    (g, p) => {
      const kept = g.v.map((v, i) => (Math.abs(g.d[i]) < p.epsilon ? v : 0));
      return {
        value: div(sum(kept), sum(g.v)),
        vars: { low_delta_volume: sum(kept), volume: sum(g.v) },
        perLevel: kept,
      };
    },
    [epsilon],
  ),
  demo(
    "absorption-near-close",
    "Two-sided volume near the close",
    12,
    (g, p) => ({
      value: sum(pick(g.a, near(g, p.k))),
      vars: { levels_in_window: pick(g.a, near(g, p.k)).length },
      perLevel: g.a.map((a, i) => (near(g, p.k)(i) ? a : null)),
    }),
    [window_],
  ),
  demo(
    "absorption-at-extremes",
    "Two-sided volume at the extremes",
    14,
    (g, p) => ({
      value: sum(pick(g.a, extreme(g, p.k))),
      vars: { levels_counted: pick(g.a, extreme(g, p.k)).length },
      perLevel: g.a.map((a, i) => (extreme(g, p.k)(i) ? a : null)),
    }),
    [ends],
  ),
  demo(
    "stop-zone-proximity",
    "Distance to the nearest high-overlap level",
    1,
    (g, p) => {
      const { threshold, set, nearest } = shelves(g, p.q);
      return {
        value: set.length ? Math.abs(nearest - g.ic) : null,
        vars: {
          threshold,
          levels_above: set.length,
          nearest_price: set.length ? g.p[nearest] : null,
        },
        perLevel: g.a.map((a) => (a > threshold ? a : null)),
      };
    },
    [quantile],
  ),
  demo(
    "stop-zone-strength",
    "Largest high-overlap level",
    6,
    (g, p) => {
      const { threshold, set, nearest } = shelves(g, p.q);
      return {
        value: set.length ? Math.max(...set.map((i) => g.a[i])) : null,
        vars: {
          threshold,
          nearest_shelf_overlap: set.length ? g.a[nearest] : null,
        },
        perLevel: g.a.map((a) => (a > threshold ? a : null)),
      };
    },
    [quantile],
  ),
  demo(
    "absorption-asymmetry",
    "Two-sided volume above and below the close",
    4,
    (g) => {
      const { above, below } = split(g);
      return {
        value: above - below,
        vars: { above, below, normalized: div(above - below, above + below) },
        perLevel: g.a,
      };
    },
  ),
  demo("delta-sign-flip-count", "Delta sign changes", 5, (g) => {
    const value = runs(g.d).length - 1;
    return {
      value,
      vars: {
        alternation_score: div(value, g.d.length - 1),
        signs: g.d.map(sign).join(" "),
      },
    };
  }),
  demo("longest-ask-dominant-run", "Longest positive-delta run", 2, (g) => ({
    value: longest(g.d, 1),
    vars: { signs: g.d.map(sign).join(" ") },
  })),
  demo("longest-bid-dominant-run", "Longest negative-delta run", 1, (g) => ({
    value: longest(g.d, -1),
    vars: { signs: g.d.map(sign).join(" ") },
  })),
  demo("mean-run-length", "Mean same-sign run length", 7 / 6, (g) => {
    const all = runs(g.d);
    const directional = all.filter((r) => r.sign !== 0);
    return {
      value: g.d.length / all.length,
      vars: {
        runs: all.length,
        directional_only: div(
          sum(directional.map((r) => r.n)),
          directional.length,
        ),
      },
    };
  }),
  demo("run-concentration", "Run concentration", 2 / 7, (g) => {
    const most = Math.max(...runs(g.d).map((r) => r.n));
    return {
      value: most / g.d.length,
      vars: {
        longest_run: most,
        directional_only:
          Math.max(longest(g.d, 1), longest(g.d, -1)) / g.d.length,
      },
    };
  }),
  demo("slope-of-delta-vs-level", "Delta slope across price", 16 / 28, (g) => ({
    value: fit(g, g.d).slope,
    vars: { levels: g.d.length },
  })),
  demo(
    "curvature-of-delta-profile",
    "Delta curvature across price",
    -20 / 84,
    (g) => ({
      value: fit(g, g.d).curvature,
      vars: { levels: g.d.length },
    }),
  ),
  demo("max-delta-gradient", "Largest adjacent delta step", 12, (g) =>
    cliff(g.d),
  ),
  demo("max-volume-gradient", "Largest adjacent volume step", 6, (g) =>
    cliff(g.v),
  ),
  demo("local-smoothness-of-delta-profile", "Delta roughness", 50, (g) =>
    roughness(g.d),
  ),
  demo("local-smoothness-of-volume-profile", "Volume roughness", 104 / 6, (g) =>
    roughness(g.v),
  ),
  demo(
    "extreme-pressure-at-high",
    "Pressure at the high",
    0.3,
    (g, p) => {
      const x = extremePressure(g, p.k, true);
      return { value: x.value, vars: { delta: x.delta, volume: x.volume } };
    },
    [ends],
  ),
  demo(
    "extreme-pressure-at-low",
    "Pressure at the low",
    -4 / 18,
    (g, p) => {
      const x = extremePressure(g, p.k, false);
      return { value: x.value, vars: { delta: x.delta, volume: x.volume } };
    },
    [ends],
  ),
  demo(
    "rejection-signature",
    "Rejection indicator",
    1,
    (g, p) => signature(g, p, false),
    [ends, tau, distance, side],
  ),
  demo(
    "acceptance-signature",
    "Acceptance indicator",
    1,
    (g, p) => signature(g, p, true),
    [ends, tau, distance, side],
    { tau: 0.2, side: 0 },
  ),
  demo(
    "close-location-vs-delta-center-of-mass",
    "Close minus delta center of mass",
    102 - 104.6,
    (g) => {
      const signed = com(g, g.d);
      const absolute = com(g, g.d.map(Math.abs));
      return {
        value: signed === null ? null : g.close - signed,
        vars: {
          delta_com: signed,
          close_minus_abs_delta_com:
            absolute === null ? null : g.close - absolute,
        },
      };
    },
  ),
  demo(
    "close-location-vs-volume-wall",
    "Close minus the largest volume level",
    3,
    (g) => {
      const top = Math.max(...g.v);
      // Ties: the level nearest the close, then the lower price.
      const tied = g.p.filter((_, i) => g.v[i] === top);
      tied.sort(
        (x, y) => Math.abs(x - g.close) - Math.abs(y - g.close) || x - y,
      );
      const wall = top > 0 ? tied[0] : null;
      return {
        value: wall === null ? null : g.close - wall,
        vars: { wall, wall_volume: top },
      };
    },
    [],
    {},
    105,
  ),
  demo(
    "pressure-near-close-vs-far-from-close",
    "Absolute delta near and far",
    14,
    (g, p) => nearFar(g, p.k, g.d.map(Math.abs)),
    [window_],
  ),
  demo(
    "volume-near-close-vs-far-from-close",
    "Volume near and far",
    38,
    (g, p) => nearFar(g, p.k, g.v),
    [window_],
  ),
  demo(
    "imbalance-near-close-vs-near-extremes",
    "Imbalance near the close and at the extremes",
    14 / 38,
    (g, p) => {
      const at = (w: number[]) => sum(pick(w, extreme(g, p.extreme)));
      const value = div(
        sum(pick(g.d, near(g, p.k))),
        sum(pick(g.v, near(g, p.k))),
      );
      return {
        value,
        vars: { near_close: value, at_extremes: div(at(g.d), at(g.v)) },
      };
    },
    [window_, { ...ends, key: "extreme", symbol: "m" }],
  ),
];
