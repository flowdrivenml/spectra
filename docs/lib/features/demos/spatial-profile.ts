// Profile (single snapshot) demonstrations for the spatial family.
import type { ParamSpec } from "../../sampling/types";
import type { Demo, Params, Profile, SpatialDemo } from "../types";
import {
  band,
  bucketOf,
  profileMid,
  quantity,
  type Side,
} from "./spatial-state";

const row = (price: number, bid: number, ask: number) => ({
  price,
  buy: 0,
  sell: 0,
  bid,
  ask,
});

/** One invented book, prices in ticks, used by every profile example. */
export const book: Profile = {
  levels: [
    row(95, 6, 0),
    row(96, 12, 0),
    row(97, 0, 0),
    row(98, 4, 0),
    row(99, 8, 0),
    row(101, 0, 6),
    row(102, 0, 2),
    row(103, 0, 10),
    row(104, 0, 0),
    row(105, 0, 30),
  ],
  close: 101,
};

const param = (
  key: string,
  label: string,
  value: number,
  min: number,
  max: number,
  step: number,
  meaning: string,
  unit = "ticks",
): ParamSpec => ({
  key,
  symbol: key,
  label,
  type: Number.isInteger(step) ? "integer" : "number",
  min,
  max,
  step,
  default: value,
  unit,
  meaning,
  raising: "See the specification page.",
});

const N = param("N", "Band width", 5, 2, 10, 1, "Ticks from the best quote");
const side = param(
  "side",
  "Side",
  1,
  -1,
  1,
  2,
  "-1 is the bid side, 1 the ask side",
  "code",
);
const sideOf = (p: Params): Side => (p.side < 0 ? "bid" : "ask");
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

const make = (
  id: string,
  title: string,
  params: ParamSpec[],
  value: number | null,
  compute: (
    profile: Profile,
    params: Params,
  ) => { value: number | null; vars: object; perLevel?: (number | null)[] },
): SpatialDemo => ({
  kind: "spatial",
  id,
  title,
  params,
  compute: compute as SpatialDemo["compute"],
  example: {
    profile: book,
    params: Object.fromEntries(params.map((p) => [p.key, p.default])),
    value,
  },
});

/** Per-level values for the levels inside either band, null outside. */
function inBands(profile: Profile, n: number) {
  const bands = [...band(profile, "bid", n), ...band(profile, "ask", n)];
  return profile.levels.map(
    (l) => bands.find((b) => b.price === l.price)?.q ?? null,
  );
}

/** Distance from mid (ticks) and size on one side of the band. */
function points(profile: Profile, s: Side, n: number) {
  const mid = profileMid(profile);
  return mid === null
    ? []
    : band(profile, s, n).map((l) => ({ d: Math.abs(l.price - mid), q: l.q }));
}

function moments(profile: Profile, p: Params) {
  const xs = points(profile, sideOf(p), p.N);
  const mass = sum(xs.map((x) => x.q));
  if (!mass) return null;
  const mean = sum(xs.map((x) => x.d * x.q)) / mass;
  const variance = sum(xs.map((x) => x.q * (x.d - mean) ** 2)) / mass;
  return { mass, mean, variance };
}

export const profileDemos: Demo[] = [
  make(
    "spatial/depth-profile",
    "Depth inside a tick band",
    [N],
    78,
    (profile, p) => {
      const b = sum(band(profile, "bid", p.N).map((l) => l.q));
      const a = sum(band(profile, "ask", p.N).map((l) => l.q));
      return {
        value: a + b,
        vars: { bidDepth: b, askDepth: a, mid: profileMid(profile) },
        perLevel: inBands(profile, p.N),
      };
    },
  ),
  make(
    "spatial/price-grids",
    "Bucketed, weighted depth under three reference prices",
    [
      param("w", "Bucket width", 2, 1, 6, 1, "Ticks per bucket"),
      param(
        "ref",
        "Reference",
        1,
        0,
        2,
        1,
        "0 absolute origin, 1 mid, 2 close",
        "code",
      ),
      param(
        "lambda",
        "Distance decay",
        0,
        0,
        1,
        0.05,
        "exp(-lambda |p - mid|)",
        "1/tick",
      ),
    ],
    6,
    (profile, p) => {
      const mid = profileMid(profile);
      if (mid === null) return { value: null, vars: {} };
      const reference = p.ref === 0 ? 0 : p.ref === 1 ? mid : profile.close;
      const zero = bucketOf(mid, reference, p.w);
      const buckets = new Map<number, number>();
      const index = profile.levels.map((l) => {
        const k = bucketOf(l.price, reference, p.w);
        const q =
          (quantity(l, "bid") + quantity(l, "ask")) *
          Math.exp(-p.lambda * Math.abs(l.price - mid));
        buckets.set(k, (buckets.get(k) ?? 0) + q);
        return k;
      });
      return {
        value: buckets.get(zero) ?? 0,
        vars: {
          reference,
          bucketOfMid: zero,
          buckets: [...buckets]
            .filter(([, q]) => q > 0)
            .map(([k, q]) => `${k}:${+q.toFixed(3)}`)
            .join(" "),
        },
        perLevel: index,
      };
    },
  ),
  make(
    "spatial/depth-imbalance-profile",
    "Cumulative depth imbalance at N ticks",
    [N],
    -18 / 78,
    (profile, p) => {
      const at = (n: number) => {
        const b = sum(band(profile, "bid", n).map((l) => l.q));
        const a = sum(band(profile, "ask", n).map((l) => l.q));
        return a + b ? (b - a) / (a + b) : null;
      };
      return {
        value: at(p.N),
        vars: { I1: at(1), I2: at(2), IN: at(p.N) },
      };
    },
  ),
  make(
    "spatial/depth-concentration",
    "Herfindahl concentration of depth",
    [N],
    1300 / 6084,
    (profile, p) => {
      const qs = [
        ...band(profile, "bid", p.N),
        ...band(profile, "ask", p.N),
      ].map((l) => l.q);
      const total = sum(qs);
      const h = total ? sum(qs.map((q) => (q / total) ** 2)) : null;
      return {
        value: h,
        vars: { total, effectiveLevels: h ? 1 / h : null },
        perLevel: inBands(profile, p.N).map((q) =>
          q === null || !total ? null : q / total,
        ),
      };
    },
  ),
  make(
    "spatial/depth-center-of-mass",
    "Centre of mass of one side",
    [N, side],
    190 / 48,
    (profile, p) => {
      const m = moments(profile, p);
      return { value: m?.mean ?? null, vars: { mass: m?.mass ?? 0 } };
    },
  ),
  make(
    "spatial/depth-dispersion",
    "Dispersion of depth around its centre",
    [N, side],
    Math.sqrt(854 / 48 - (190 / 48) ** 2),
    (profile, p) => {
      const m = moments(profile, p);
      return {
        value: m ? Math.sqrt(m.variance) : null,
        vars: { mean: m?.mean ?? null, variance: m?.variance ?? null },
      };
    },
  ),
  make(
    "spatial/depth-slope",
    "Slope of cumulative depth through the origin",
    [N, side],
    388 / 55,
    (profile, p) => {
      let c = 0;
      let xy = 0;
      let xx = 0;
      for (const x of points(profile, sideOf(p), p.N)) {
        c += x.q;
        xy += x.d * c;
        xx += x.d * x.d;
      }
      return { value: xx ? xy / xx : null, vars: { sumDC: xy, sumDD: xx } };
    },
  ),
  make(
    "spatial/depth-curvature",
    "Quadratic-fit curvature of cumulative depth",
    [N, side],
    46 / 7,
    (profile, p) => {
      const q = band(profile, sideOf(p), p.N).map((l) => l.q);
      if (q.length < 3) return { value: null, vars: {} };
      let c = 0;
      const C = q.map((v) => (c += v));
      const centre = (C.length - 1) / 2;
      const squares = C.map((_, k) => (k - centre) ** 2);
      const mean = sum(squares) / C.length;
      const w = squares.map((v) => v - mean);
      const den = sum(w.map((v) => v * v));
      const num = sum(w.map((v, k) => v * C[k]));
      return {
        value: (2 * num) / den,
        vars: { numerator: num, denominator: den },
      };
    },
  ),
  make(
    "spatial/depth-convexity",
    "Signed area between cumulative share and uniform depth",
    [N, side],
    23 / 60,
    (profile, p) => {
      const q = band(profile, sideOf(p), p.N).map((l) => l.q);
      const total = sum(q);
      if (!total) return { value: null, vars: { total } };
      let c = 0;
      let area = 0;
      q.forEach((v, k) => {
        c += v;
        area += (k + 1) / q.length - c / total;
      });
      return {
        value: (2 * area) / q.length,
        vars: { total, sumOfDifferences: area },
      };
    },
  ),
  make(
    "spatial/liquidity-gaps",
    "Longest run of empty ticks",
    [N, side],
    1,
    (profile, p) => {
      let run = 0;
      let longest = 0;
      let empty = 0;
      for (const l of band(profile, sideOf(p), p.N)) {
        run = l.q ? 0 : run + 1;
        empty += l.q ? 0 : 1;
        longest = Math.max(longest, run);
      }
      return { value: longest, vars: { emptyTicks: empty } };
    },
  ),
  make(
    "spatial/liquidity-walls",
    "Levels far above the median occupied size",
    [
      N,
      param(
        "m",
        "Multiple",
        3,
        1,
        10,
        0.5,
        "Threshold over the median",
        "ratio",
      ),
    ],
    1,
    (profile, p) => {
      const qs = [...band(profile, "bid", p.N), ...band(profile, "ask", p.N)]
        .map((l) => l.q)
        .filter((q) => q > 0)
        .sort((a, b) => a - b);
      if (!qs.length) return { value: null, vars: {} };
      const median = (qs[(qs.length - 1) >> 1] + qs[qs.length >> 1]) / 2;
      const threshold = p.m * median;
      return {
        value: qs.filter((q) => q >= threshold).length,
        vars: { median, threshold },
        perLevel: inBands(profile, p.N).map((q) =>
          q === null ? null : q >= threshold ? 1 : 0,
        ),
      };
    },
  ),
  make(
    "spatial/cumulative-executable-liquidity",
    "Displayed size reachable within a distance from mid",
    [side, param("d", "Distance", 3, 0.5, 8, 0.5, "Ticks from mid")],
    18,
    (profile, p) => {
      const mid = profileMid(profile);
      if (mid === null) return { value: null, vars: {} };
      const s = sideOf(p);
      return {
        value: sum(
          profile.levels
            .filter((l) => Math.abs(l.price - mid) <= p.d)
            .map((l) => quantity(l, s)),
        ),
        vars: { mid },
      };
    },
  ),
  make(
    "spatial/execution-cost-curve",
    "Snapshot cost of walking the book",
    [side, param("Q", "Order size", 15, 1, 60, 1, "Units to execute", "units")],
    1531 / 15 - 100,
    (profile, p) => {
      const mid = profileMid(profile);
      if (mid === null) return { value: null, vars: {} };
      const s = sideOf(p);
      const sorted = profile.levels
        .filter((l) => quantity(l, s) > 0)
        .sort((a, b) => Math.abs(a.price - mid) - Math.abs(b.price - mid));
      let left = p.Q;
      let paid = 0;
      for (const l of sorted) {
        const x = Math.min(left, quantity(l, s));
        paid += x * l.price;
        left -= x;
      }
      if (left > 0) return { value: null, vars: { unfilled: left } };
      const vwap = paid / p.Q;
      return { value: Math.abs(vwap - mid), vars: { mid, vwap } };
    },
  ),
];
