// Zone detection, multi-scale memory, transitions, composites and the
// experimental support and resistance constructions. Website code only.
import type { ParamSpec } from "../../sampling/types";
import type {
  Demo,
  Params,
  Profile,
  SequenceDemo,
  SpatialDemo,
} from "../types";
import {
  adaptiveBandwidth,
  dbscan,
  kde,
  meanShift,
  modes,
  peaks,
  prominence,
  runs,
  scaleSurvival,
  smooth,
  threshold,
  total,
  ward,
  watershed,
  zonesOf,
} from "../sr-zones";
import { phaseCode, runZone } from "../sr-transitions";

const id = (slug: string) => "support-resistance/" + slug;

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

type Result = ReturnType<SequenceDemo["compute"]>;
const sequence = (
  slug: string,
  title: string,
  inputLabel: string,
  params: ParamSpec[],
  input: number[],
  value: number | null,
  compute: (input: number[], p: Params) => Result,
): SequenceDemo => ({
  kind: "sequence",
  id: id(slug),
  title,
  inputLabel,
  params,
  compute,
  example: {
    input,
    params: Object.fromEntries(params.map((p) => [p.key, p.default])),
    value,
  },
});

/** Fixed-size records from a flat list; an incomplete tail is ignored. */
const records = (input: number[], size: number): number[][] =>
  Array.from({ length: Math.floor(input.length / size) }, (_, i) =>
    input.slice(i * size, (i + 1) * size),
  );
const clean = (input: number[]) => input.map((x) => Math.max(0, x));

// ---------------------------------------------------------------------------
// Zone detection. The input is mass per consecutive tick.

export const profile = [1, 3, 8, 6, 2, 4, 3, 1, 1, 7, 9, 2];
const MASS = "Mass at consecutive price ticks";

const describe = (v: number[], labels: number[]) =>
  zonesOf(v, labels)
    .map((z) => `${z.lower}..${z.upper}`)
    .join(", ") || "none";

const segment = (
  slug: string,
  title: string,
  params: ParamSpec[],
  value: number,
  label: (v: number[], p: Params) => number[],
) =>
  sequence(slug, title, MASS, params, profile, value, (input, p) => {
    const v = clean(input);
    const labels = label(v, p);
    return {
      value: zonesOf(v, labels).length,
      series: labels,
      vars: { zonesByTickIndex: describe(v, labels) },
    };
  });

const cutShare = param(
  "theta",
  "Threshold share",
  0.5,
  0.05,
  1,
  0.05,
  "Fraction of the largest mass",
  "ratio",
);
const bandwidth = param(
  "h",
  "Bandwidth",
  1,
  0.25,
  4,
  0.25,
  "Kernel standard deviation",
);

const detectors: Demo[] = [
  segment(
    "zone-threshold-segmentation",
    "Threshold segmentation",
    [cutShare],
    2,
    (v, p) => threshold(v, p.theta),
  ),
  sequence(
    "zone-local-peaks",
    "Local peaks",
    MASS,
    [param("r", "Radius", 1, 1, 4, 1, "Neighbours compared on each side")],
    profile,
    3,
    (input, p) => {
      const v = clean(input);
      const at = peaks(v, p.r);
      return {
        value: at.length,
        series: v.map((x, i) => (at.includes(i) ? x : null)),
        vars: { peakIndices: at.join(", ") || "none" },
      };
    },
  ),
  sequence(
    "zone-peak-prominence",
    "Peak prominence",
    MASS,
    [
      param(
        "rho",
        "Minimum prominence",
        4,
        0,
        10,
        0.5,
        "Smallest prominence kept",
        "mass",
      ),
    ],
    profile,
    2,
    (input, p) => {
      const v = clean(input);
      const all = peaks(v).map((i) => [i, prominence(v, i)]);
      return {
        value: all.filter(([, x]) => x >= p.rho).length,
        series: v.map((_, i) => all.find(([j]) => j === i)?.[1] ?? null),
        vars: {
          prominenceByPeak:
            all.map(([i, x]) => `${i}: ${x}`).join(", ") || "none",
        },
      };
    },
  ),
  segment(
    "zone-level-grouping",
    "Contiguous level grouping",
    [
      param("c", "Absolute floor", 3, 0, 10, 1, "Smallest mass kept", "mass"),
      param("g", "Gap allowed", 0, 0, 4, 1, "Ticks below the floor bridged"),
    ],
    3,
    (v, p) =>
      runs(
        v.map((x) => x > 0 && x >= p.c),
        p.g,
      ),
  ),
  sequence(
    "zone-kernel-density",
    "Kernel density modes",
    MASS,
    [bandwidth],
    profile,
    2,
    (input, p) => {
      const v = clean(input);
      const f = kde(v, p.h);
      const at = modes(f);
      return {
        value: total(v) > 0 ? at.length : null,
        series: f,
        vars: {
          modeIndices: at.join(", ") || "none",
          densitySum: total(f),
        },
      };
    },
  ),
  sequence(
    "zone-gaussian-smoothing",
    "Gaussian smoothing",
    MASS,
    [{ ...bandwidth, key: "sigma", symbol: "σ" }],
    profile,
    2,
    (input, p) => {
      const s = smooth(clean(input), p.sigma);
      const at = modes(s);
      return {
        value: at.length,
        series: s,
        vars: { modeIndices: at.join(", ") || "none" },
      };
    },
  ),
  sequence(
    "zone-mean-shift",
    "Mean shift",
    MASS,
    [bandwidth],
    profile,
    2,
    (input, p) => {
      const v = clean(input);
      const r = meanShift(v, p.h);
      return {
        value: r.modes.length,
        series: r.labels.map((l) => (l ? r.modes[l - 1] : null)),
        vars: { modes: r.modes.map((m) => m.toFixed(3)).join(", ") || "none" },
      };
    },
  ),
  segment(
    "zone-dbscan",
    "Density-based clustering",
    [
      param("eps", "Neighbourhood", 1, 1, 4, 1, "Reach in ticks"),
      param(
        "mass",
        "Core mass",
        12,
        1,
        40,
        1,
        "Mass needed within reach",
        "mass",
      ),
    ],
    2,
    (v, p) => dbscan(v, p.eps, p.mass),
  ),
  segment(
    "zone-hierarchical",
    "Contiguity-constrained Ward clustering",
    [
      param(
        "cut",
        "Ward cut",
        20,
        0,
        200,
        1,
        "Largest increase in squared spread accepted",
        "mass × ticks²",
      ),
    ],
    3,
    (v, p) => ward(v, p.cut),
  ),
  sequence(
    "zone-adaptive-bandwidth",
    "Adaptive bandwidth",
    MASS,
    [{ ...bandwidth, key: "h0", symbol: "h0" }],
    profile,
    2,
    (input, p) => {
      const v = clean(input);
      const h = adaptiveBandwidth(v, p.h0);
      const at = modes(kde(v, h));
      return {
        value: total(v) > 0 ? at.length : null,
        series: h,
        vars: { modeIndices: at.join(", ") || "none" },
      };
    },
  ),
  sequence(
    "zone-multi-resolution",
    "Multi-resolution peaks",
    MASS,
    [{ ...bandwidth, key: "h1", symbol: "h1", label: "Finest bandwidth" }],
    profile,
    2,
    (input, p) => {
      const found = scaleSurvival(clean(input), [p.h1, 2 * p.h1, 4 * p.h1]);
      return {
        value: found.filter((f) => f.scales === 3).length,
        series: input.map(
          (_, i) => found.find((f) => f.price === i)?.scales ?? null,
        ),
        vars: {
          scalesSurvivedByMode:
            found.map((f) => `${f.price}: ${f.scales}`).join(", ") || "none",
        },
      };
    },
  ),
  segment(
    "zone-watershed",
    "Watershed segmentation",
    [
      param(
        "d",
        "Merge depth",
        3,
        0,
        10,
        0.5,
        "Smallest peak-to-saddle height that keeps a basin",
        "mass",
      ),
      param("floor", "Floor", 1, 0, 10, 0.5, "Mass left unassigned", "mass"),
    ],
    2,
    (v, p) => watershed(v, p.d, p.floor),
  ),
];

// ---------------------------------------------------------------------------
// Transitions.

export const path = [106, 103, 101, 100, 102, 104, 101, 97, 96, 95, 98, 100];

const transitions = sequence(
  "zone-transitions",
  "Zone interaction state machine",
  "Prices in ticks, one per observation, zone approached from above",
  [
    param("L", "Lower boundary", 99, 90, 110, 1, "Zone lower boundary", "tick"),
    param(
      "U",
      "Upper boundary",
      101,
      90,
      110,
      1,
      "Zone upper boundary",
      "tick",
    ),
    param("reject", "Rejection distance", 3, 1, 8, 1, "Ticks back outside"),
    param("margin", "Break margin", 1, 0, 5, 1, "Ticks past the far edge"),
    param("dwell", "Dwell", 2, 1, 6, 1, "Observations to accept", "events"),
  ],
  path,
  2,
  (input, p) => {
    const lower = Math.min(p.L, p.U);
    const steps = runZone(input, {
      lower,
      upper: Math.max(p.L, p.U),
      side: 1,
      approach: 3,
      hysteresis: 1,
      touch: 0,
      reject: p.reject,
      margin: p.margin,
      dwell: p.dwell,
      timeout: 100,
    });
    const log = steps.flatMap((s, i) => s.events.map((e) => `${i} ${e}`));
    return {
      value: steps.at(-1)?.state.tests ?? 0,
      series: steps.map((s) => phaseCode[s.state.phase]),
      vars: {
        role: steps.at(-1)?.state.side === -1 ? "resistance" : "support",
        events: log.join("; ") || "none",
      },
    };
  },
);

// ---------------------------------------------------------------------------
// Multi-scale memory: volume at one price, one value per second.

/** Decayed mass after each second, divided by the expected weight so far. */
export function rates(volume: number[], halfLife: number): number[] {
  const g = 2 ** (-1 / halfLife);
  let mass = 0;
  let weight = 0;
  return volume.map((q) => {
    mass = g * mass + q;
    weight = g * weight + 1;
    return mass / weight;
  });
}

const contrast = sequence(
  "horizon-contrast",
  "Short against long memory",
  "Volume executed in each second",
  [
    param("short", "Short half-life", 2, 1, 30, 1, "Fast memory", "s"),
    param("long", "Long half-life", 16, 2, 300, 1, "Slow memory", "s"),
  ],
  [4, 4, 4, 4, 4, 4, 4, 4, 16, 16],
  1.492,
  (input, p) => {
    const v = clean(input);
    const s = rates(v, p.short);
    const l = rates(v, p.long);
    const ratio = s.map((x, i) => (l[i] > 0 ? x / l[i] : null));
    const last = ratio.at(-1) ?? null;
    return {
      value: last === null ? null : Number(last.toFixed(3)),
      series: ratio,
      vars: { shortRate: s.at(-1) ?? null, longRate: l.at(-1) ?? null },
    };
  },
);

const dominant = sequence(
  "dominant-horizon",
  "Dominant horizon and concentration",
  "Volume executed in each second",
  [],
  [12, 12, 0, 0, 0, 0, 0, 0],
  16,
  (input): Result => {
    const v = clean(input);
    const horizons = [1, 4, 16];
    const last = horizons.map((h) => rates(v, h).at(-1) ?? 0);
    const sum = total(last);
    if (!(sum > 0)) return { value: null, vars: { rate: 0 } };
    const share = last.map((x) => x / sum);
    const entropy = -share.reduce(
      (a, q) => (q > 0 ? a + q * Math.log(q) : a),
      0,
    );
    return {
      value: horizons[last.indexOf(Math.max(...last))],
      series: last,
      vars: {
        ratesByHalfLife: last.map((x) => x.toFixed(3)).join(", "),
        concentration: 1 - entropy / Math.log(horizons.length),
      },
    };
  },
);

// ---------------------------------------------------------------------------
// Composite field over a book and executed volume.

const rank = (values: number[]) =>
  values.map(
    (x) =>
      (values.filter((y) => y < x).length +
        0.5 * values.filter((y) => y === x).length) /
      values.length,
  );

const level = (price: number, v: number, bid: number, ask: number) => ({
  price,
  buy: price > 100 ? v : 0,
  sell: price < 100 ? v : 0,
  bid,
  ask,
});
const compositeProfile: Profile = {
  close: 100,
  levels: [
    level(97, 40, 5, 0),
    level(98, 10, 30, 0),
    level(99, 20, 20, 0),
    level(101, 5, 0, 10),
  ],
};

const composite: Demo = {
  kind: "spatial",
  id: id("composite"),
  title: "Combining executed volume and displayed depth",
  params: [
    param(
      "w",
      "Volume weight",
      0.5,
      0,
      1,
      0.05,
      "Depth gets the rest",
      "ratio",
    ),
    param(
      "method",
      "Combination",
      0,
      0,
      2,
      1,
      "0 weighted sum, 1 weighted geometric mean, 2 minimum",
      "code",
    ),
  ],
  compute(profile, p) {
    const rows = profile.levels;
    const volume = rank(rows.map((r) => r.buy + r.sell));
    const depth = rank(rows.map((r) => (r.bid ?? 0) + (r.ask ?? 0)));
    const score = rows.map((_, i) => {
      const [a, b] = [volume[i], depth[i]];
      if (p.method === 1) return a ** p.w * b ** (1 - p.w);
      if (p.method === 2) return Math.min(a, b);
      return p.w * a + (1 - p.w) * b;
    });
    const best = score.indexOf(Math.max(...score));
    return {
      value: rows.length ? score[best] : null,
      perLevel: score,
      vars: { bestPrice: rows[best]?.price ?? null },
    };
  },
  example: {
    profile: compositeProfile,
    params: { w: 0.5, method: 0 },
    value: 0.625,
  },
};

// ---------------------------------------------------------------------------
// Experimental constructions.

const experimental: Demo[] = [
  sequence(
    "defense-efficiency",
    "Historical defense efficiency",
    "Pairs: aggressive volume into the zone, adverse mid move in ticks",
    [param("a0", "Move floor", 1, 0.25, 5, 0.25, "Added to total movement")],
    [10, 0, 6, 1, 14, 1],
    10,
    (input, p) => {
      const rows = records(clean(input), 2);
      const volume = total(rows.map((r) => r[0]));
      const move = total(rows.map((r) => r[1]));
      return {
        value: rows.length ? volume / (move + p.a0) : null,
        vars: { volume, adverseTicks: move },
      };
    },
  ),
  sequence(
    "replenishment-elasticity",
    "Replenishment response",
    "Triples: depth before, executed, depth after the window",
    [],
    [10, 4, 9, 10, 8, 6, 12, 2, 12],
    0.5714285714285714,
    (input) => {
      const rows = records(clean(input), 3);
      const e = rows.map((r) => r[1]);
      const n = rows.map(([d0, x, d1]) => d1 - d0 + x);
      const xx = total(e.map((x) => x * x));
      return {
        value: xx > 0 ? total(e.map((x, i) => x * n[i])) / xx : null,
        series: n,
        vars: { netAdditions: n.join(", ") || "none" },
      };
    },
  ),
  sequence(
    "level-fatigue",
    "Level fatigue slope",
    "Pairs per test: aggressive volume, penetration in ticks",
    [],
    [20, 1, 20, 2, 20, 3],
    0.05,
    (input) => {
      const rows = records(clean(input), 2).filter((r) => r[0] > 0);
      const y = rows.map(([e, d]) => d / e);
      const n = y.length;
      const kbar = (n + 1) / 2;
      const ybar = total(y) / (n || 1);
      const sxx = total(y.map((_, i) => (i + 1 - kbar) ** 2));
      const sxy = total(y.map((v, i) => (i + 1 - kbar) * (v - ybar)));
      return {
        value: n >= 3 ? sxy / sxx : null,
        series: y,
        vars: { tests: n },
      };
    },
  ),
  sequence(
    "activity-migration",
    "Migration of the activity center",
    "Pairs, one per second: price, quantity",
    [param("h", "Half-life", 1, 0.5, 60, 0.5, "Memory of volume", "s")],
    [100, 4, 102, 4],
    1.3333333333333286,
    (input, p) => {
      const g = 2 ** (-1 / p.h);
      let mass = 0;
      let moment = 0;
      const centers = records(input, 2).map(([price, q]) => {
        mass = g * mass + Math.max(0, q);
        moment = g * moment + Math.max(0, q) * price;
        return mass > 0 ? moment / mass : null;
      });
      const [a, b] = centers.slice(-2);
      return {
        value: centers.length > 1 && a !== null && b !== null ? b! - a! : null,
        series: centers,
        vars: { center: centers.at(-1) ?? null },
      };
    },
  ),
  {
    kind: "spatial",
    id: id("liquidity-vacuum"),
    title: "Liquidity vacuum below the next active price",
    params: [
      param(
        "Z",
        "Zone volume",
        10,
        1,
        100,
        1,
        "Volume marking a zone",
        "units",
      ),
      param(
        "d",
        "Reference depth",
        4,
        1,
        50,
        1,
        "Depth counted as full",
        "units",
      ),
    ],
    compute(prof, p): ReturnType<SpatialDemo["compute"]> {
      const above = prof.levels
        .filter((l) => l.price > prof.close)
        .sort((a, b) => a.price - b.price);
      const zone = above.find((l) => l.buy + l.sell >= p.Z);
      if (!zone) return { value: null, vars: { zone: "none found" } };
      // Integer ticks strictly between; an unlisted tick is unknown here.
      const n = zone.price - prof.close - 1;
      const gap = above.filter((l) => l.price < zone.price);
      if (n <= 0 || gap.length < n || gap.some((l) => l.ask === undefined))
        return { value: null, vars: { zone: zone.price, ticksBetween: n } };
      const filled = total(gap.map((l) => Math.min(l.ask!, p.d)));
      return {
        value: 1 - filled / (n * p.d),
        vars: { zone: zone.price, ticksBetween: n, cappedDepth: filled },
      };
    },
    example: {
      profile: {
        close: 100,
        levels: [2, 0, 1, 8, 9].map((ask, i) => ({
          price: 101 + i,
          buy: i === 4 ? 20 : 0,
          sell: 0,
          ask,
        })),
      },
      params: { Z: 10, d: 4 },
      value: 0.5625,
    },
  },
  sequence(
    "horizon-agreement",
    "Multi-scale agreement",
    "Pairs per price: short-memory mass, long-memory mass",
    [cutShare],
    [10, 6, 8, 2, 1, 9, 0, 10],
    0.25,
    (input, p) => {
      const rows = records(clean(input), 2);
      const sets = [0, 1].map((k) => {
        const max = Math.max(0, ...rows.map((r) => r[k]));
        return rows.map((r) => max > 0 && r[k] >= p.theta * max);
      });
      const both = rows.filter((_, i) => sets[0][i] && sets[1][i]).length;
      const either = rows.filter((_, i) => sets[0][i] || sets[1][i]).length;
      return {
        value: either ? both / either : null,
        series: rows.map((_, i) => Number(sets[0][i]) + Number(sets[1][i])),
        vars: { inBoth: both, inEither: either },
      };
    },
  ),
  {
    kind: "spatial",
    id: id("support-asymmetry"),
    title: "Support asymmetry around the close",
    params: [param("l", "Decay distance", 10, 1, 50, 1, "e-folding distance")],
    compute(prof, p) {
      let support = 0;
      let resistance = 0;
      const perLevel = prof.levels.map((r) => {
        const d = r.price - prof.close;
        const w = Math.exp(-Math.abs(d) / p.l);
        if (d < 0) support += w * r.sell;
        if (d > 0) resistance += w * r.buy;
        return d < 0 ? w * r.sell : d > 0 ? -w * r.buy : 0;
      });
      const sum = support + resistance;
      return {
        value: sum > 0 ? (support - resistance) / sum : null,
        perLevel,
        vars: { support, resistance },
      };
    },
    example: {
      profile: {
        close: 100,
        levels: [
          { price: 99, buy: 4, sell: 12 },
          { price: 101, buy: 4, sell: 3 },
        ],
      },
      params: { l: 10 },
      value: 0.5,
    },
  },
  sequence(
    "memory-book-divergence",
    "Divergence of the book from its history",
    "Pairs per price: current depth, historical mean depth",
    [],
    [2, 8, 8, 2],
    0.6000000000000001,
    (input) => {
      const rows = records(clean(input), 2);
      const a = total(rows.map((r) => r[0]));
      const b = total(rows.map((r) => r[1]));
      if (!(a > 0 && b > 0))
        return { value: null, vars: { current: a, historical: b } };
      const diff = rows.map((r) => r[0] / a - r[1] / b);
      return {
        value: 0.5 * total(diff.map(Math.abs)),
        series: diff,
        vars: { current: a, historical: b },
      };
    },
  ),
  sequence(
    "structural-compression",
    "Corridor compression",
    "Pairs over time: nearest support upper edge, nearest resistance lower edge",
    [],
    [95, 105, 96, 104, 98, 102],
    0.6,
    (input) => {
      const widths = records(input, 2).map(([s, r]) => r - s);
      const first = widths[0];
      const last = widths.at(-1);
      return {
        value: widths.length > 1 && first > 0 ? (first - last!) / first : null,
        series: widths,
        vars: { firstWidth: first ?? null, lastWidth: last ?? null },
      };
    },
  ),
  sequence(
    "defense-withdrawal",
    "Defense-to-withdrawal shift",
    "Net additions per interval at the zone (change in depth plus executions)",
    [param("k", "Recent window", 2, 1, 10, 1, "Intervals", "intervals")],
    [5, 5, 5, -5, -5],
    0.6,
    (input, p) => {
      const share = (xs: number[]) => {
        const all = total(xs.map(Math.abs));
        return all > 0 ? total(xs.map((x) => Math.max(-x, 0))) / all : null;
      };
      const recent = input.length >= p.k ? share(input.slice(-p.k)) : null;
      const long = share(input);
      return {
        value: recent === null || long === null ? null : recent - long,
        vars: { recentShare: recent, fullShare: long },
      };
    },
  ),
  sequence(
    "segmentation-consensus",
    "Consensus across detector settings",
    MASS,
    [param("i", "Price index", 3, 0, 11, 1, "Tick examined", "index")],
    [1, 6, 9, 4, 7, 0],
    1 / 3,
    (input, p) => {
      const v = clean(input);
      const runsOf = [0.3, 0.5, 0.7].map((t) => threshold(v, t));
      const consensus = v.map(
        (_, i) => runsOf.filter((l) => l[i]).length / runsOf.length,
      );
      return {
        value: consensus[p.i] ?? null,
        series: consensus,
        vars: { settings: "threshold shares 0.3, 0.5, 0.7" },
      };
    },
  ),
  sequence(
    "unrevisited-activity",
    "Unrevisited activity share",
    "Trade prices in ticks, one unit each",
    [param("d", "Departure", 3, 1, 10, 1, "Distance that closes a visit")],
    [100, 100, 101, 104, 105, 105],
    0.5,
    (input, p) => {
      // state: 0 market still near, 1 departed and not revisited, 2 revisited
      const book = new Map<number, { v: number; state: 0 | 1 | 2 }>();
      const series = input.map((price) => {
        for (const [at, cell] of book) {
          if (cell.state === 1 && at === price) cell.state = 2;
          else if (cell.state === 0 && Math.abs(price - at) >= p.d)
            cell.state = 1;
        }
        const cell = book.get(price) ?? { v: 0, state: 0 as const };
        book.set(price, { v: cell.v + 1, state: cell.state });
        const all = [...book.values()];
        return (
          total(all.filter((c) => c.state === 1).map((c) => c.v)) /
          total(all.map((c) => c.v))
        );
      });
      return { value: series.at(-1) ?? null, series, vars: {} };
    },
  ),
];

export const demos: Demo[] = [
  ...detectors,
  transitions,
  contrast,
  dominant,
  composite,
  ...experimental,
];
