import type { Demo, Level, Profile, SpatialDemo } from "../types";
import type { ParamSpec } from "../../sampling/types";
import { ID, param, side, type Result } from "./support-structure-common";

const massOf = (l: Level) => l.buy + l.sell;
const lv = (price: number, total: number) => ({
  price,
  buy: Math.floor(total / 2),
  sell: Math.ceil(total / 2),
});
export const geometryProfile: Profile = {
  close: 100,
  levels: [
    lv(96, 8),
    lv(97, 30),
    lv(98, 6),
    lv(99, 2),
    lv(102, 14),
    lv(103, 25),
    lv(105, 12),
  ],
};
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
const onSide = (p: Profile, l: Level, c: number) =>
  c === 0 || (l.price - p.close) * c > 0;
const mapOf = (p: Profile) =>
  new Map(p.levels.map((l) => [l.price, massOf(l)]));

const theta = param(
  "theta",
  "\\theta",
  "Significance threshold",
  10,
  [1, 100, 1],
  "units",
  "Historical volume that makes a price significant.",
  "Fewer significant prices.",
);
const windowParam = (v: number) =>
  param(
    "k",
    "K",
    "Window",
    v,
    [1, 50, 1],
    "ticks",
    "Ticks from the reference considered.",
    "Includes more distant prices.",
  );

const spatial = (
  slug: string,
  title: string,
  params: ParamSpec[],
  value: number,
  compute: SpatialDemo["compute"],
  profile: Profile = geometryProfile,
): SpatialDemo => ({
  kind: "spatial",
  id: ID + slug,
  title,
  params,
  compute,
  example: {
    profile,
    params: Object.fromEntries(params.map((p) => [p.key, p.default])),
    value,
  },
});

export const kernels = (d: number, p: Record<string, number>) => [
  Math.exp(-p.lambda * d),
  Math.exp(-(d * d) / (2 * p.sigma * p.sigma)),
  (d + p.eps) ** -p.alpha,
  Number(d <= p.k),
];

const weighting = spatial(
  "distance-weighting",
  "Four distance weights on one historical distribution",
  [
    param(
      "kernel",
      "w",
      "Weight: 0 exponential, 1 Gaussian, 2 inverse, 3 window",
      0,
      [0, 3, 1],
      "none",
      "Which weighting function is reported.",
      "Selects the next function.",
    ),
    param(
      "lambda",
      "\\lambda",
      "Exponential rate",
      0.5,
      [0.05, 3, 0.05],
      "1/tick",
      "Exponential weight.",
      "Concentrates on nearby prices.",
    ),
    param(
      "sigma",
      "\\sigma",
      "Gaussian scale",
      2,
      [0.25, 20, 0.25],
      "ticks",
      "Gaussian weight.",
      "Reaches further.",
    ),
    param(
      "alpha",
      "\\alpha",
      "Inverse power",
      1,
      [0.25, 4, 0.25],
      "none",
      "Inverse-distance weight.",
      "Concentrates on nearby prices.",
    ),
    param(
      "eps",
      "\\varepsilon",
      "Inverse offset",
      1,
      [0.1, 5, 0.1],
      "ticks",
      "Keeps the inverse weight finite at distance 0.",
      "Flattens the peak.",
    ),
    windowParam(2),
    param(
      "side",
      "c",
      "Side: -1 below, 0 both, 1 above",
      -1,
      [-1, 1, 1],
      "none",
      "Which prices enter.",
      "Moves upward.",
    ),
  ],
  2 * Math.exp(-0.5) +
    6 * Math.exp(-1) +
    30 * Math.exp(-1.5) +
    8 * Math.exp(-2),
  (profile, p): Result => {
    const rows = profile.levels.map((l) =>
      onSide(profile, l, p.side)
        ? kernels(Math.abs(l.price - profile.close), p).map(
            (w) => w * massOf(l),
          )
        : [0, 0, 0, 0],
    );
    const totals = [0, 1, 2, 3].map((i) => sum(rows.map((r) => r[i])));
    return {
      value: profile.levels.length ? totals[p.kernel] : null,
      perLevel: rows.map((r) => r[p.kernel]),
      vars: {
        exponential: totals[0],
        gaussian: totals[1],
        inverse: totals[2],
        window: totals[3],
      },
    };
  },
);

const chosen = (profile: Profile, c: number, t: number) =>
  profile.levels.filter((l) => onSide(profile, l, c) && massOf(l) >= t);
const nearestPrice = (
  profile: Profile,
  c: number,
  t: number,
): number | null => {
  const list = chosen(profile, c, t).map((l) => l.price);
  if (!list.length) return null;
  return c < 0 ? Math.max(...list) : Math.min(...list);
};

const units = (d: number, ref: number, p: Record<string, number>) => ({
  ticks: d,
  priceDistance: d * p.tau,
  bps: ref > 0 ? (1e4 * d) / ref : null,
  percent: ref > 0 ? (100 * d) / ref : null,
  volatilities: p.sigma > 0 ? d / p.sigma : null,
  spreads: p.spread > 0 ? d / p.spread : null,
});

const nearestLevel = spatial(
  "distance-to-nearest-level",
  "Distance to the nearest significant price in six units",
  [
    theta,
    side(-1),
    param(
      "unit",
      "u",
      "Unit: 0 ticks, 1 price, 2 bps, 3 percent, 4 volatility, 5 spread",
      0,
      [0, 5, 1],
      "none",
      "Unit of the reported value.",
      "Selects the next unit.",
    ),
    param(
      "tau",
      "\\tau",
      "Tick size",
      0.5,
      [0.01, 10, 0.01],
      "price units",
      "Price value of one tick.",
      "Larger absolute distance.",
    ),
    param(
      "sigma",
      "\\sigma",
      "Volatility",
      6,
      [0, 100, 1],
      "ticks",
      "Price-change scale over a declared horizon.",
      "Smaller normalised distance.",
    ),
    param(
      "spread",
      "S",
      "Spread",
      2,
      [0, 100, 1],
      "ticks",
      "Current quoted spread.",
      "Smaller normalised distance.",
    ),
  ],
  3,
  (profile, p): Result => {
    const price = nearestPrice(profile, p.side, p.theta);
    if (price === null) return { value: null, vars: { price } };
    const all = units(Math.abs(price - profile.close), profile.close, p);
    return {
      value: Object.values(all)[p.unit],
      vars: { level: price, ...all },
    };
  },
);

const strongest = spatial(
  "distance-to-strongest-level",
  "Distance to the price with the most historical volume on one side",
  [side(-1), windowParam(10)],
  3,
  (profile, p): Result => {
    const list = profile.levels.filter(
      (l) =>
        onSide(profile, l, p.side) &&
        Math.abs(l.price - profile.close) <= p.k &&
        massOf(l) > 0,
    );
    if (!list.length) return { value: null, vars: { price: null } };
    const d = (l: Level) => Math.abs(l.price - profile.close);
    const top = [...list].sort(
      (a, b) => massOf(b) - massOf(a) || d(a) - d(b),
    )[0];
    return { value: d(top), vars: { price: top.price, strength: massOf(top) } };
  },
);

const corridor = (
  slug: string,
  title: string,
  position: boolean,
  value: number,
) =>
  spatial(slug, title, [theta], value, (profile, p): Result => {
    const lower = nearestPrice(profile, -1, p.theta);
    const upper = nearestPrice(profile, 1, p.theta);
    const width = lower === null || upper === null ? null : upper - lower;
    const at = width === null ? null : (profile.close - lower!) / width;
    return {
      value: position ? at : width,
      vars: { lower, upper, width, position: at },
    };
  });

const density = spatial(
  "level-density",
  "Historical volume or significant prices per tick",
  [
    windowParam(5),
    side(-1),
    theta,
    param(
      "output",
      "o",
      "Output: 0 volume per tick, 1 significant prices per tick",
      0,
      [0, 1, 1],
      "none",
      "Which density.",
      "Counts prices.",
    ),
  ],
  9.2,
  (profile, p): Result => {
    const inWindow = (l: Level) =>
      onSide(profile, l, p.side) && Math.abs(l.price - profile.close) <= p.k;
    const perLevel = profile.levels.map((l) => (inWindow(l) ? massOf(l) : 0));
    const count = profile.levels.filter(
      (l) => inWindow(l) && massOf(l) >= p.theta,
    ).length;
    const volume = sum(perLevel) / p.k;
    return {
      value: p.output ? count / p.k : volume,
      perLevel,
      vars: { volumePerTick: volume, significantPerTick: count / p.k },
    };
  },
);

const clearance = spatial(
  "directional-clearance",
  "Ticks before the accumulated historical volume reaches a quantity",
  [
    param(
      "quantity",
      "Q",
      "Quantity",
      10,
      [1, 500, 1],
      "units",
      "Volume to accumulate.",
      "Further to travel.",
    ),
    side(1),
  ],
  2,
  (profile, p): Result => {
    const list = profile.levels
      .filter((l) => onSide(profile, l, p.side) && massOf(l) > 0)
      .sort((a, b) => (a.price - b.price) * p.side);
    let total = 0;
    for (const l of list) {
      total += massOf(l);
      if (total >= p.quantity)
        return {
          value: Math.abs(l.price - profile.close),
          vars: { reachedAt: l.price, accumulated: total },
        };
    }
    return { value: null, vars: { reachedAt: null, accumulated: total } };
  },
);

const gap = spatial(
  "activity-gap",
  "Longest run of nearly empty ticks around the reference",
  [
    windowParam(5),
    param(
      "floor",
      "\\varepsilon",
      "Empty floor",
      0,
      [0, 50, 1],
      "units",
      "A tick at or below this volume is empty.",
      "Longer gaps.",
    ),
  ],
  2,
  (profile, p): Result => {
    if (!profile.levels.length) return { value: null, vars: {} };
    const m = mapOf(profile);
    let run = 0,
      best = 0,
      end = 0;
    for (let x = profile.close - p.k; x <= profile.close + p.k; x++) {
      run = (m.get(x) ?? 0) <= p.floor ? run + 1 : 0;
      if (run > best) [best, end] = [run, x];
    }
    return {
      value: best,
      vars: { from: best ? end - best + 1 : null, to: best ? end : null },
    };
  },
);

const derivatives = spatial(
  "field-derivatives",
  "Gradient and curvature of the historical volume field",
  [
    param(
      "offset",
      "o",
      "Offset from reference",
      0,
      [-20, 20, 1],
      "ticks",
      "Tick at which the derivative is taken.",
      "Moves upward.",
    ),
    param(
      "h",
      "h",
      "Step",
      1,
      [1, 10, 1],
      "ticks",
      "Finite-difference step.",
      "Coarser derivative.",
    ),
    param(
      "order",
      "n",
      "Order: 1 gradient, 2 curvature",
      1,
      [1, 2, 1],
      "none",
      "Which derivative.",
      "Reports curvature.",
    ),
  ],
  -1,
  (profile, p): Result => {
    const m = mapOf(profile);
    const x = profile.close + p.offset;
    const [a, b, c] = [-p.h, 0, p.h].map((d) => m.get(x + d) ?? 0);
    const gradient = (c - a) / (2 * p.h);
    const curvature = (c - 2 * b + a) / (p.h * p.h);
    return {
      value: p.order === 1 ? gradient : curvature,
      vars: { below: a, at: b, above: c, gradient, curvature },
    };
  },
);

const concentration = spatial(
  "spatial-concentration",
  "Concentration of historical volume within a window",
  [windowParam(5)],
  (64 + 900 + 36 + 4 + 196 + 625 + 144) / (97 * 97),
  (profile, p): Result => {
    const perLevel = profile.levels.map((l) =>
      Math.abs(l.price - profile.close) <= p.k ? massOf(l) : 0,
    );
    const total = sum(perLevel);
    if (!total) return { value: null, vars: { total } };
    const shares = perLevel.map((x) => x / total);
    const value = sum(shares.map((s) => s * s));
    return {
      value,
      perLevel: shares,
      vars: { total, effectivePrices: 1 / value },
    };
  },
);

const center = spatial(
  "strength-center-of-mass",
  "Volume-weighted price on one side",
  [windowParam(5), side(-1)],
  4464 / 46,
  (profile, p): Result => {
    const perLevel = profile.levels.map((l) =>
      onSide(profile, l, p.side) && Math.abs(l.price - profile.close) <= p.k
        ? massOf(l)
        : 0,
    );
    const total = sum(perLevel);
    if (!total) return { value: null, vars: { total } };
    const value =
      sum(profile.levels.map((l, i) => l.price * perLevel[i])) / total;
    return {
      value,
      perLevel,
      vars: { total, offsetFromReference: value - profile.close },
    };
  },
);

const asymmetry = spatial(
  "spatial-asymmetry",
  "Volume below against volume above",
  [windowParam(5)],
  (46 - 51) / 97,
  (profile, p): Result => {
    const part = (c: number) =>
      sum(
        profile.levels
          .filter(
            (l) =>
              onSide(profile, l, c) && Math.abs(l.price - profile.close) <= p.k,
          )
          .map(massOf),
      );
    const below = part(-1);
    const above = part(1);
    const value = below + above > 0 ? (below - above) / (below + above) : null;
    return { value, vars: { below, above } };
  },
);

export const demos: Demo[] = [
  weighting,
  nearestLevel,
  strongest,
  corridor(
    "corridor-width",
    "Ticks between the nearest significant prices",
    false,
    5,
  ),
  corridor(
    "corridor-position",
    "Position of the reference between those prices",
    true,
    0.6,
  ),
  density,
  clearance,
  gap,
  derivatives,
  concentration,
  center,
  asymmetry,
];
