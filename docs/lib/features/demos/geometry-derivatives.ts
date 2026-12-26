// Derivatives quantities computed from short, editable publication snapshots.
import { none, param, parts, sequence, show, sum } from "./geometry-common";

const positive = (x: number[]) => x.every((v) => v > 0);
const nonNegative = (x: number[]) => x.every((v) => v >= 0);

/** Sum `value` by bucket upper edge, ceil(price / size) · size. */
export function byBucket(price: number[], value: number[], size: number) {
  const out = new Map<number, number>();
  price.forEach((p, i) => {
    const key = Math.ceil(p / size) * size;
    out.set(key, (out.get(key) ?? 0) + value[i]);
  });
  return [...out].sort((a, b) => a[0] - b[0]);
}
const table = (rows: [number, number][]) =>
  Object.fromEntries(rows.map(([k, v]) => [`bucket ${k}`, v]));

const futures = sequence(
  "derivatives/futures-basis",
  "Annualised futures basis",
  "Futures price, spot price, days to expiry",
  [],
  (x) => {
    if (x.length !== 3 || !positive(x))
      return none("need positive F, S and days");
    const [F, S, days] = x;
    return {
      value: ((F / S - 1) * 365) / days,
      vars: { "F − S": F - S, "F/S − 1": F / S - 1 },
    };
  },
  { input: [10100, 10000, 30], value: (0.01 * 365) / 30 },
);

const calendar = sequence(
  "derivatives/calendar-spread",
  "Calendar spread and annualised roll",
  "Near price, far price, near days, far days",
  [],
  (x) => {
    if (x.length !== 4 || !positive(x) || x[3] <= x[2])
      return none("need two expiries in order");
    return {
      value: ((x[1] / x[0] - 1) * 365) / (x[3] - x[2]),
      vars: { "F2 − F1": x[1] - x[0], "days between": x[3] - x[2] },
    };
  },
  { input: [100, 101, 30, 91], value: (0.01 * 365) / 61 },
);

const level = sequence(
  "derivatives/aggregate-open-interest",
  "Open interest in a common base unit",
  "Native open interest per venue, then base units per native unit",
  [],
  (input) => {
    const s = parts(input, 2);
    if (!s || !nonNegative(s[0]) || !positive(s[1]))
      return none("need quantities and positive factors");
    const q = s[0].map((v, i) => v * s[1][i]);
    return { value: sum(q), vars: { "per venue": show(q) } };
  },
  { input: [5000, 30, 0.001, 1], value: 35 },
);

const change = sequence(
  "derivatives/open-interest-flow",
  "Open interest change, increases, decreases and turnover",
  "Successive open interest publications",
  [],
  (x) => {
    if (x.length < 2 || !nonNegative(x)) return none("need two publications");
    const d = x.slice(1).map((v, i) => v - x[i]);
    const up = sum(d.map((v) => Math.max(v, 0)));
    const down = sum(d.map((v) => Math.max(-v, 0)));
    return {
      value: x[x.length - 1] - x[0],
      vars: { increases: up, decreases: down, turnover: up + down },
      series: [null, ...d],
    };
  },
  { input: [100, 104, 101, 106], value: 6 },
);

const priceOi = sequence(
  "derivatives/price-open-interest",
  "Price and open interest quadrant",
  "Price before, price now, open interest before, open interest now",
  [],
  (x) => {
    if (x.length !== 4 || !positive(x))
      return none("need four positive values");
    const r = Math.log(x[1] / x[0]);
    const g = Math.log(x[3] / x[2]);
    const code = r && g ? (r > 0 ? (g > 0 ? 1 : 2) : g > 0 ? 3 : 4) : null;
    return { value: code, vars: { r: r, g: g } };
  },
  { input: [100, 101, 50, 48], value: 2 },
);

const concentration = sequence(
  "derivatives/open-interest-concentration",
  "Open interest concentration",
  "Open interest per venue or contract, in one unit",
  [],
  (x) => {
    if (!x.length || !nonNegative(x) || !sum(x))
      return none("need a positive total");
    const s = x.map((v) => v / sum(x));
    const h = sum(s.map((v) => v * v));
    return { value: h, vars: { shares: show(s), "1/H": 1 / h } };
  },
  { input: [60, 30, 10], value: 0.46 },
);

export const perEight = (rate: number[], hours: number[]) =>
  rate.map((r, i) => (r * 8) / hours[i]);

const funding = sequence(
  "derivatives/aggregate-funding-rate",
  "Open-interest-weighted eight-hour-equivalent funding",
  "Rates per interval, then interval hours, then open interest",
  [],
  (input) => {
    const s = parts(input, 3);
    if (!s || !positive(s[1]) || !nonNegative(s[2]) || !sum(s[2]))
      return none("need rates, positive intervals and weights");
    const r = perEight(s[0], s[1]);
    return {
      value: sum(r.map((v, i) => v * s[2][i])) / sum(s[2]),
      vars: { "r₈ per venue": r.join(", ") },
    };
  },
  { input: [0.0001, 0.00002, 8, 1, 300, 100], value: 0.000115 },
);

const fundingChange = sequence(
  "derivatives/funding-rate-change",
  "Change of the published funding rate",
  "Successive rates of one contract, one interval basis",
  [],
  (x) => {
    if (x.length < 2) return none("need two publications");
    const d = x.map((v, i) => (i ? v - x[i - 1] : null));
    return {
      value: d[d.length - 1],
      vars: { publications: x.length },
      series: d,
    };
  },
  { input: [0.0001, 0.00015, 0.00012], value: -0.00003 },
);

const divergence = sequence(
  "derivatives/funding-divergence",
  "Range of eight-hour-equivalent funding across venues",
  "Rates per venue, then their interval hours",
  [],
  (input) => {
    const s = parts(input, 2);
    if (!s || s[0].length < 2 || !positive(s[1]))
      return none("need two venues");
    const r = perEight(s[0], s[1]);
    return {
      value: Math.max(...r) - Math.min(...r),
      vars: { "r₈ per venue": r.join(", ") },
    };
  },
  { input: [0.0001, 0.00002, 0.00005, 8, 1, 4], value: 0.00006 },
);

const signedLabel =
  "Liquidations: + closes a long, − closes a short (base units)";
export const sides = (x: number[]) => ({
  long: sum(x.map((v) => Math.max(v, 0))),
  short: sum(x.map((v) => Math.max(-v, 0))),
});

const liqVolume = sequence(
  "derivatives/liquidation-volume",
  "Liquidation volume by liquidated side",
  signedLabel,
  [],
  (x) => {
    const s = sides(x);
    return {
      value: s.long + s.short,
      vars: { "L (longs)": s.long, "S (shorts)": s.short },
    };
  },
  { input: [2, -5, 1], value: 8 },
);

const liqImbalance = sequence(
  "derivatives/liquidation-imbalance",
  "Liquidation imbalance",
  signedLabel,
  [],
  (x) => {
    const s = sides(x);
    if (!(s.long + s.short)) return none("no liquidation observed");
    return {
      value: (s.short - s.long) / (s.short + s.long),
      vars: { "L (longs)": s.long, "S (shorts)": s.short },
    };
  },
  { input: [2, -5, 1], value: 0.25 },
);

const liqIntensity = sequence(
  "derivatives/liquidation-intensity",
  "Trailing liquidation arrival rate",
  "Receipt times of observed liquidations in ms, ascending",
  [
    param(
      "h",
      "h",
      "Window",
      1000,
      [100, 3600000, 100],
      "ms",
      "Trailing window (t − h, t] ending at the last event",
      "smooths the rate",
    ),
  ],
  (x, p) => {
    if (!x.length) return none();
    const t = x[x.length - 1];
    const n = x.filter((v) => v > t - p.h && v <= t).length;
    return { value: n / (p.h / 1000), vars: { count: n, "h (s)": p.h / 1000 } };
  },
  { input: [100, 900, 1500, 1600, 1900], params: { h: 1000 }, value: 3 },
);

const strikes = "Strikes, then open interest of each contract";

const byStrike = sequence(
  "derivatives/options-oi-by-strike",
  "Option open interest by strike",
  strikes,
  [],
  (input) => {
    const s = parts(input, 2);
    if (!s || !nonNegative(s[1])) return none("need strikes and open interest");
    const rows = new Map<number, number>();
    s[0].forEach((k, i) => rows.set(k, (rows.get(k) ?? 0) + s[1][i]));
    const sorted = [...rows].sort((a, b) => b[1] - a[1] || a[0] - b[0]);
    return {
      value: sorted[0][0],
      vars: Object.fromEntries(sorted.map(([k, v]) => [`K = ${k}`, v])),
    };
  },
  { input: [90, 100, 110, 100, 5, 7, 9, 4], value: 100 },
);

const byExpiry = sequence(
  "derivatives/options-oi-by-expiry",
  "Share of option open interest expiring within a horizon",
  "Days to expiry, then open interest of each contract",
  [
    param(
      "d",
      "d",
      "Horizon",
      7,
      [0, 3650, 1],
      "days",
      "Contracts with at most this many days are counted",
      "raises the share",
    ),
  ],
  (input, p) => {
    const s = parts(input, 2);
    if (!s || !nonNegative(s[1]) || !sum(s[1]))
      return none("need a positive total");
    const near = sum(s[1].filter((_, i) => s[0][i] >= 0 && s[0][i] <= p.d));
    return { value: near / sum(s[1]), vars: { near, total: sum(s[1]) } };
  },
  { input: [1, 7, 30, 90, 10, 20, 30, 40], params: { d: 7 }, value: 0.3 },
);

const distance = sequence(
  "derivatives/strike-distance-distribution",
  "Open interest near the underlying price",
  strikes,
  [
    param(
      "S",
      "S",
      "Underlying price",
      100,
      [1, 1e7, 1],
      "quote units",
      "Reference price known at the same time",
      "shifts every distance",
    ),
    param(
      "x",
      "x",
      "Half-width",
      5,
      [0, 100, 0.5],
      "%",
      "Contracts with |K − S|/S within this are counted",
      "raises the share",
    ),
  ],
  (input, p) => {
    const s = parts(input, 2);
    if (!s || !nonNegative(s[1]) || !sum(s[1]) || !(p.S > 0)) return none();
    const d = s[0].map((k) => (100 * (k - p.S)) / p.S);
    const near = sum(s[1].filter((_, i) => Math.abs(d[i]) <= p.x + 1e-9));
    return { value: near / sum(s[1]), vars: { "distance %": show(d), near } };
  },
  {
    input: [90, 98, 103, 120, 1, 2, 3, 4],
    params: { S: 100, x: 5 },
    value: 0.5,
  },
);

const positioning = sequence(
  "derivatives/positioning-ratios",
  "Pooled long/short ratio",
  "Long/short ratios per venue, then their weights",
  [],
  (input) => {
    const s = parts(input, 2);
    if (!s || !positive(s[0]) || !nonNegative(s[1]) || !sum(s[1]))
      return none("need ratios and weights");
    const f = sum(s[0].map((r, i) => (s[1][i] * r) / (1 + r))) / sum(s[1]);
    return {
      value: f / (1 - f),
      vars: {
        "pooled long fraction": f,
        "mean of ratios": sum(s[0].map((r, i) => r * s[1][i])) / sum(s[1]),
      },
    };
  },
  { input: [3, 1, 1, 1], value: 5 / 3 },
);

const bucket = param(
  "b",
  "Δp",
  "Bucket size",
  20,
  [0.1, 10000, 0.1],
  "price units",
  "Width of a price bucket",
  "merges more price levels",
);

const oiProfile = sequence(
  "derivatives/open-interest-profile",
  "Open interest change by price at publication",
  "Reference price at each publication, then the change in open interest",
  [bucket],
  (input, p) => {
    const s = parts(input, 2);
    if (!s || !positive(s[0])) return none("need prices and changes");
    return { value: sum(s[1]), vars: table(byBucket(s[0], s[1], p.b)) };
  },
  { input: [100.2, 101, 119, 121, 5, -2, 3, -4], params: { b: 20 }, value: 2 },
);

const liqProfile = sequence(
  "derivatives/liquidation-profile",
  "Liquidated volume by price",
  "Liquidation prices, then signed quantities (+ long, − short liquidated)",
  [bucket],
  (input, p) => {
    const s = parts(input, 2);
    if (!s || !positive(s[0])) return none("need prices and quantities");
    const rows = byBucket(s[0], s[1].map(Math.abs), p.b);
    const longs = new Map(
      byBucket(
        s[0],
        s[1].map((v) => Math.max(v, 0)),
        p.b,
      ),
    );
    return {
      value: Math.max(...rows.map((r) => r[1])),
      vars: Object.fromEntries(
        rows.map(([k, v]) => [
          `bucket ${k}`,
          `long ${longs.get(k)}, short ${v - longs.get(k)!}`,
        ]),
      ),
    };
  },
  { input: [100.2, 101, 121, 2, -5, 1], params: { b: 20 }, value: 7 },
);

export const derivativeDemos = [
  futures,
  calendar,
  level,
  change,
  priceOi,
  concentration,
  funding,
  fundingChange,
  divergence,
  liqVolume,
  liqImbalance,
  liqIntensity,
  byStrike,
  byExpiry,
  distance,
  positioning,
  oiProfile,
  liqProfile,
];
