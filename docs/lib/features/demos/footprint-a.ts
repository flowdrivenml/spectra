// Website demonstrations for footprint sections A (pressure) and B (volume
// geometry). One small calculator per specification page; shared example.
import type { Demo, Output, Params, Profile, SpatialDemo } from "../types";
import type { ParamSpec } from "../../sampling/types";
import {
  centerOfMass,
  centralMoment,
  ladder,
  mean,
  median,
  perLevel,
  pointOfControl,
  position,
  ratio,
  standardizedMoment,
  sum,
  topSum,
  type Row,
} from "../footprint";

export const profile: Profile = {
  close: 102,
  levels: [
    { price: 100, buy: 2, sell: 8 },
    { price: 101, buy: 12, sell: 8 },
    { price: 102, buy: 9, sell: 1 },
    { price: 103, buy: 0, sell: 0 },
    { price: 104, buy: 6, sell: 4 },
  ],
};

type Result = Output & { perLevel?: (number | null)[] };
type Ctx = {
  rows: Row[];
  close: number;
  volume: number[];
  delta: number[];
  abs: number[];
  /** Delta over volume of the traded levels only. */
  r: number[];
  by: (f: (r: Row, i: number) => number | null) => (number | null)[];
};

function demo(
  slug: string,
  title: string,
  expected: number | null,
  compute: (c: Ctx, p: Params) => Result,
  params: ParamSpec[] = [],
): SpatialDemo {
  return {
    kind: "spatial",
    id: `footprint/${slug}`,
    title,
    params,
    compute(input, p) {
      const rows = ladder(input.levels);
      if (rows.length === 0)
        return { value: null, vars: { state: "empty footprint" } };
      return compute(
        {
          rows,
          close: input.close,
          volume: rows.map((x) => x.volume),
          delta: rows.map((x) => x.delta),
          abs: rows.map((x) => Math.abs(x.delta)),
          r: rows.filter((x) => x.volume > 0).map((x) => x.delta / x.volume),
          by: (f) => perLevel(input, rows, f),
        },
        p,
      );
    },
    example: {
      profile,
      params: Object.fromEntries(params.map((x) => [x.key, x.default])),
      value: expected,
    },
  };
}

const levelRatio = (x: Row) => ratio(x.delta, x.volume);
const share = (x: number, total: number) => ratio(x, total);

/** Skewness or kurtosis of one per-level series. */
const shape = (xs: number[], order: 3 | 4): Result => ({
  value: standardizedMoment(xs, order),
  vars: {
    L: xs.length,
    mean: mean(xs),
    m2: centralMoment(xs, 2),
    [`m${order}`]: centralMoment(xs, order),
  },
});

const volumeCom = (rows: Row[]) => centerOfMass(rows, (x) => x.volume);
const deltaCom = (rows: Row[]) => centerOfMass(rows, (x) => x.delta);

/** Wall position and close position on the ladder. */
function wall(c: Ctx) {
  const star = pointOfControl(c.rows, c.close);
  return { star, at: position(c.rows, c.close) };
}

export const demos: Demo[] = [
  demo("total-delta", "Total delta", 8, (c) => ({
    value: sum(c.delta),
    vars: {
      B: sum(c.rows.map((x) => x.buy)),
      S: sum(c.rows.map((x) => x.sell)),
    },
    perLevel: c.by((x) => x.delta),
  })),
  demo("total-absolute-delta", "Total absolute delta", 20, (c) => ({
    value: sum(c.abs),
    vars: { "abs(total delta)": Math.abs(sum(c.delta)), V: sum(c.volume) },
    perLevel: c.by((x) => Math.abs(x.delta)),
  })),
  demo("net-imbalance-ratio", "Net imbalance ratio", 0.16, (c) => ({
    value: ratio(sum(c.delta), sum(c.volume)),
    vars: { "total delta": sum(c.delta), V: sum(c.volume) },
  })),
  demo("mean-level-imbalance", "Mean level imbalance", 0.15, (c) => ({
    value: mean(c.r),
    vars: { "traded levels": c.r.length, "sum r": sum(c.r) },
    perLevel: c.by(levelRatio),
  })),
  demo("median-level-imbalance", "Median level imbalance", 0.2, (c) => ({
    value: median(c.r),
    vars: {
      "sorted r": [...c.r]
        .sort((a, b) => a - b)
        .map((x) => +x.toFixed(4))
        .join(", "),
    },
    perLevel: c.by(levelRatio),
  })),
  demo("max-level-imbalance-ratio", "Max level imbalance", 0.8, (c) => ({
    value: Math.max(...c.r),
    vars: { "traded levels": c.r.length },
    perLevel: c.by(levelRatio),
  })),
  demo("min-level-imbalance-ratio", "Min level imbalance", -0.6, (c) => ({
    value: Math.min(...c.r),
    vars: { "traded levels": c.r.length },
    perLevel: c.by(levelRatio),
  })),
  demo("count-of-ask-dominant-levels", "Ask-dominant levels", 3, (c) => ({
    value: c.delta.filter((d) => d > 0).length,
    vars: { L: c.rows.length },
    perLevel: c.by((x) => (x.delta > 0 ? 1 : 0)),
  })),
  demo("count-of-bid-dominant-levels", "Bid-dominant levels", 1, (c) => ({
    value: c.delta.filter((d) => d < 0).length,
    vars: { L: c.rows.length },
    perLevel: c.by((x) => (x.delta < 0 ? 1 : 0)),
  })),
  demo("fraction-of-ask-dominant-levels", "Ask-dominant fraction", 0.6, (c) => {
    const n = c.delta.filter((d) => d > 0).length;
    return {
      value: ratio(n, c.rows.length),
      vars: { count: n, L: c.rows.length },
      perLevel: c.by((x) => (x.delta > 0 ? 1 : 0)),
    };
  }),
  demo("fraction-of-bid-dominant-levels", "Bid-dominant fraction", 0.2, (c) => {
    const n = c.delta.filter((d) => d < 0).length;
    return {
      value: ratio(n, c.rows.length),
      vars: { count: n, L: c.rows.length },
      perLevel: c.by((x) => (x.delta < 0 ? 1 : 0)),
    };
  }),
  demo("delta-concentration", "Delta concentration", 0.4, (c) => ({
    value: share(Math.max(...c.abs), sum(c.abs)),
    vars: { "max abs delta": Math.max(...c.abs), "sum abs delta": sum(c.abs) },
    perLevel: c.by((x) => share(Math.abs(x.delta), sum(c.abs))),
  })),
  demo("top-3-delta-concentration", "Top-3 delta concentration", 0.9, (c) => ({
    value: share(topSum(c.abs, 3), sum(c.abs)),
    vars: { "top-3 sum": topSum(c.abs, 3), "sum abs delta": sum(c.abs) },
    perLevel: c.by((x) => share(Math.abs(x.delta), sum(c.abs))),
  })),
  demo("delta-center-of-mass-signed", "Signed delta center", 103.5, (c) => ({
    value: deltaCom(c.rows),
    vars: {
      "sum (p - low) delta": sum(
        c.rows.map((x) => (x.price - c.rows[0].price) * x.delta),
      ),
      "total delta": sum(c.delta),
      "bounded moment (ticks from close)": ratio(
        sum(c.rows.map((x) => (x.price - c.close) * x.delta)),
        sum(c.abs),
      ),
    },
    perLevel: c.by((x) => x.delta),
  })),
  demo(
    "absolute-delta-center-of-mass",
    "Absolute-delta center",
    101.4,
    (c) => ({
      value: centerOfMass(c.rows, (x) => Math.abs(x.delta)),
      vars: { "sum abs delta": sum(c.abs), low: c.rows[0].price },
      perLevel: c.by((x) => Math.abs(x.delta)),
    }),
  ),
  demo(
    "distance-between-volume-com-and-delta-com",
    "Volume-to-delta center distance",
    1.9,
    (c) => {
      const v = volumeCom(c.rows);
      const d = deltaCom(c.rows);
      const a = centerOfMass(c.rows, (x) => Math.abs(x.delta));
      return {
        value: v === null || d === null ? null : Math.abs(v - d),
        vars: {
          "volume COM": v,
          "delta COM": d,
          "bounded variant": v === null || a === null ? null : Math.abs(v - a),
        },
      };
    },
  ),
  demo("delta-skew-across-levels", "Delta skewness", -0.33652, (c) =>
    shape(c.delta, 3),
  ),
  demo("delta-kurtosis-across-levels", "Delta kurtosis", 2.198819, (c) =>
    shape(c.delta, 4),
  ),
  demo(
    "delta-dispersion-standard-deviation",
    "Delta standard deviation",
    4.630335,
    (c) => ({
      value: Math.sqrt(centralMoment(c.delta, 2)!),
      vars: { mean: mean(c.delta), variance: centralMoment(c.delta, 2) },
      perLevel: c.by((x) => x.delta - mean(c.delta)!),
    }),
  ),
  demo("delta-mad-robust-dispersion", "Delta MAD", 2, (c) => {
    const m = median(c.delta)!;
    return {
      value: median(c.delta.map((d) => Math.abs(d - m))),
      vars: { "median delta": m, L: c.rows.length },
      perLevel: c.by((x) => Math.abs(x.delta - m)),
    };
  }),
  demo("total-volume", "Total volume", 50, (c) => ({
    value: sum(c.volume),
    vars: { L: c.rows.length },
    perLevel: c.by((x) => x.volume),
  })),
  demo("mean-per-level-volume", "Mean level volume", 10, (c) => ({
    value: mean(c.volume),
    vars: { V: sum(c.volume), L: c.rows.length },
    perLevel: c.by((x) => x.volume),
  })),
  demo("median-per-level-volume", "Median level volume", 10, (c) => ({
    value: median(c.volume),
    vars: {
      "sorted volume": [...c.volume].sort((a, b) => a - b).join(", "),
    },
    perLevel: c.by((x) => x.volume),
  })),
  demo(
    "max-per-level-volume-largest-footprint-node",
    "Largest node volume",
    20,
    (c) => ({
      value: Math.max(...c.volume),
      vars: { "node price": c.rows[wall(c).star].price },
      perLevel: c.by((x) => x.volume),
    }),
  ),
  demo("volume-concentration", "Volume concentration", 0.4, (c) => ({
    value: share(Math.max(...c.volume), sum(c.volume)),
    vars: { "max volume": Math.max(...c.volume), V: sum(c.volume) },
    perLevel: c.by((x) => share(x.volume, sum(c.volume))),
  })),
  demo(
    "top-3-volume-concentration",
    "Top-3 volume concentration",
    0.8,
    (c) => ({
      value: share(topSum(c.volume, 3), sum(c.volume)),
      vars: { "top-3 sum": topSum(c.volume, 3), V: sum(c.volume) },
      perLevel: c.by((x) => share(x.volume, sum(c.volume))),
    }),
  ),
  demo("volume-center-of-mass", "Volume center of mass", 101.6, (c) => ({
    value: volumeCom(c.rows),
    vars: { V: sum(c.volume), "close minus COM": c.close - volumeCom(c.rows)! },
    perLevel: c.by((x) => x.volume),
  })),
  demo("volume-dispersion-variance", "Level volume variance", 40, (c) => {
    const com = volumeCom(c.rows)!;
    return {
      value: centralMoment(c.volume, 2),
      vars: {
        mean: mean(c.volume),
        "price variance (variant)": ratio(
          sum(c.rows.map((x) => x.volume * (x.price - com) ** 2)),
          sum(c.volume),
        ),
      },
      perLevel: c.by((x) => x.volume - mean(c.volume)!),
    };
  }),
  demo("volume-skewness-across-levels", "Volume skewness", 0, (c) =>
    shape(c.volume, 3),
  ),
  demo("volume-kurtosis-across-levels", "Volume kurtosis", 2.5, (c) =>
    shape(c.volume, 4),
  ),
  demo(
    "thin-air-fraction",
    "Thin-air fraction",
    0.2,
    (c, p) => {
      const threshold = p.kappa * mean(c.volume)!;
      return {
        value: ratio(
          c.volume.filter((v) => v < threshold).length,
          c.rows.length,
        ),
        vars: {
          threshold,
          "empty fraction": ratio(
            c.volume.filter((v) => v === 0).length,
            c.rows.length,
          ),
        },
        perLevel: c.by((x) => (x.volume < threshold ? 1 : 0)),
      };
    },
    [
      {
        key: "kappa",
        symbol: "κ",
        label: "Threshold as a multiple of mean level volume",
        type: "number",
        min: 0,
        max: 2,
        step: 0.05,
        default: 0.5,
        unit: "ratio",
        meaning: "A level is thin when its volume is below κ times the mean.",
        raising: "Classifies more levels as thin.",
      },
    ],
  ),
  demo("liquidity-wall-level", "Highest-volume level", 101, (c) => {
    const { star } = wall(c);
    return {
      value: c.rows[star].price,
      vars: { "ladder index": star + 1, volume: c.rows[star].volume },
      perLevel: c.by((x, i) => (i === star ? x.volume : 0)),
    };
  }),
  demo(
    "distance-from-close-level-to-liquidity-wall",
    "Close-to-wall distance",
    1,
    (c) => {
      const { star, at } = wall(c);
      return {
        value: at === null ? null : Math.abs(star - at),
        vars: {
          "wall index": star + 1,
          "close index": at === null ? null : at + 1,
          "signed (wall - close)": at === null ? null : star - at,
        },
      };
    },
  ),
  demo(
    "distance-from-extremes-to-liquidity-wall",
    "Extreme-to-wall distance",
    1,
    (c) => {
      const { star } = wall(c);
      return {
        value: Math.min(star, c.rows.length - 1 - star),
        vars: {
          "from low": star,
          "from high": c.rows.length - 1 - star,
          L: c.rows.length,
        },
      };
    },
  ),
  demo("volume-above-vs-below-close", "Volume above the close", 10, (c) => {
    const part = (keep: (p: number) => boolean) =>
      sum(c.rows.filter((x) => keep(x.price)).map((x) => x.volume));
    return {
      value:
        position(c.rows, c.close) === null ? null : part((p) => p > c.close),
      vars: {
        above: part((p) => p > c.close),
        below: part((p) => p < c.close),
        "at close": part((p) => p === c.close),
      },
      perLevel: c.by((x) => Math.sign(x.price - c.close) * x.volume),
    };
  }),
  demo("volume-above-vs-below-vwap", "Volume above VWAP", 20, (c) => {
    const vwap = volumeCom(c.rows)!;
    // Exact side of the VWAP: compare p * V with the price-volume sum.
    const total = sum(c.volume);
    const notional = sum(c.rows.map((x) => x.price * x.volume));
    const side = (p: number) => Math.sign(p * total - notional);
    const part = (s: number) =>
      sum(c.rows.filter((x) => side(x.price) === s).map((x) => x.volume));
    return {
      value: part(1),
      vars: {
        VWAP: vwap,
        below: part(-1),
        "at VWAP": part(0),
      },
      perLevel: c.by((x) => side(x.price) * x.volume),
    };
  }),
  demo(
    "volume-near-extremes-vs-mid",
    "Edge volume fraction",
    0.4,
    (c, p) => {
      const L = c.rows.length;
      const edge = (i: number) => i < p.k || i >= L - p.k;
      const inEdge = sum(c.volume.filter((_, i) => edge(i)));
      return {
        value: ratio(inEdge, sum(c.volume)),
        vars: {
          "edge volume": inEdge,
          V: sum(c.volume),
          "value for a flat profile": Math.min(1, (2 * p.k) / L),
        },
        perLevel: c.by((x, i) => (edge(i) ? x.volume : 0)),
      };
    },
    [
      {
        key: "k",
        symbol: "k",
        label: "Levels counted at each extreme",
        type: "integer",
        min: 1,
        max: 20,
        step: 1,
        default: 1,
        unit: "levels",
        meaning: "The k lowest and k highest ladder levels form the edge set.",
        raising: "Moves interior volume into the edge set.",
      },
    ],
  ),
];
