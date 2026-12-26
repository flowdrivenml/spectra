// Calculations behind the experimental visualizations. Every function that takes
// frames uses only the frames it is given, so passing a replay cut at the cursor
// keeps the result causal. Exceptions say so in their names or comments.
import { LEVELS, LOW, type Episode, type Frame } from "./visualization";

export type Series = (number | null)[];
export type Grid = (number | null)[][]; // [column = time][row = price index]

export const sum = (a: number[]) => a.reduce((s, v) => s + v, 0);
const present = (a: Series) => a.filter((v): v is number => v !== null);
export const mean = (a: number[]) => (a.length ? sum(a) / a.length : 0);

/** Per-step retention for a half-life in steps. */
export const retention = (halfLife: number) => 2 ** (-1 / halfLife);

/* Historical liquidity memory */

export const memoryMeasures = {
  current: "Displayed size now",
  memory: "Decayed time-weighted depth",
  peak: "Largest size seen",
  added: "Cumulative additions",
  removed: "Cumulative removals",
  executed: "Executed quantity",
  replenished: "Replenished quantity",
  occupancy: "Occupancy (share of observed time)",
  turnover: "Turnover (removals / mean depth)",
  age: "Age of current spell (s)",
  unseen: "Seconds since observed",
  depleted: "Seconds since depletion",
} as const;
export type MemoryMeasure = keyof typeof memoryMeasures;
export type LevelMemory = Record<MemoryMeasure, number | null> & {
  bidShare: number | null;
};

export function memory(frames: Frame[], halfLife: number) {
  const keep = retention(halfLife);
  const state = Array.from({ length: LEVELS }, () => ({
    memory: null as number | null,
    peak: null as number | null,
    added: 0,
    removed: 0,
    executed: 0,
    replenished: 0,
    seen: 0,
    occupied: 0,
    total: 0,
    age: 0,
    last: null as number | null,
    empty: null as number | null,
    bid: 0,
  }));
  return frames.map((f) =>
    state.map((s, i): LevelMemory => {
      const q = f.depth[i];
      s.added += f.added[i];
      s.removed += f.consumed[i] + f.withdrawn[i];
      s.executed += f.buy[i] + f.sell[i];
      s.replenished += f.replenished[i];
      if (q !== null) {
        s.memory = s.memory === null ? q : keep * s.memory + (1 - keep) * q;
        s.peak = Math.max(s.peak ?? 0, q);
        s.seen++;
        s.total += q;
        s.last = f.step;
        if (q > 0) {
          s.occupied++;
          s.age++;
          if (f.side[i] === "bid") s.bid++;
        } else {
          s.age = 0;
          s.empty = f.step;
        }
      } else s.age = 0;
      const known = s.seen > 0;
      return {
        current: q,
        memory: s.memory,
        peak: s.peak,
        added: known ? s.added : null,
        removed: known ? s.removed : null,
        executed: known ? s.executed : null,
        replenished: known ? s.replenished : null,
        occupancy: known ? s.occupied / s.seen : null,
        turnover: s.total > 0 ? s.removed / (s.total / s.seen) : null,
        age: q === null ? null : s.age,
        unseen: s.last === null ? null : f.step - s.last,
        depleted: s.empty === null ? null : f.step - s.empty,
        bidShare: s.occupied ? s.bid / s.occupied : null,
      };
    }),
  );
}

/* Persistence: Kaplan-Meier with right censoring */

export function survival(spells: { duration: number; ended: boolean }[]) {
  const times = [
    ...new Set(spells.filter((s) => s.ended).map((s) => s.duration)),
  ].sort((a, b) => a - b);
  let alive = 1;
  return times.map((t) => {
    const atRisk = spells.filter((s) => s.duration >= t).length;
    const events = spells.filter((s) => s.ended && s.duration === t).length;
    alive *= 1 - events / atRisk;
    return { t, atRisk, events, survival: alive };
  });
}
export const lifetime = (e: Episode) => e.last - e.birth + 1;
export const spells = (episodes: Episode[]) =>
  episodes.map((e) => ({
    duration: lifetime(e),
    ended: e.end === "depleted",
  }));

/* Liquidity flow: a declared mathematical correspondence, not order movement */

export type Move = { from: number; to: number; mass: number };
export function transport(before: number[], after: number[]) {
  const stay = before.map((v, i) => Math.min(v, after[i]));
  const surplus = before.map((v, i) => v - stay[i]);
  const deficit = after.map((v, i) => v - stay[i]);
  const out = sum(surplus);
  const into = sum(deficit);
  const moved = Math.min(out, into);
  // The larger side is scaled down; its remainder appears or disappears.
  const s = surplus.map((v) => (out ? (v * moved) / out : 0));
  const d = deficit.map((v) => (into ? (v * moved) / into : 0));
  const moves: Move[] = [];
  let j = 0;
  for (let i = 0; i < s.length; i++) {
    let left = s[i];
    while (left > 1e-9 && j < d.length) {
      const m = Math.min(left, d[j]);
      if (m > 1e-9) moves.push({ from: i, to: j, mass: m });
      left -= m;
      d[j] -= m;
      if (d[j] <= 1e-9) j++;
    }
  }
  return {
    moves,
    appeared: Math.max(0, into - moved),
    disappeared: Math.max(0, out - moved),
    work: sum(moves.map((m) => m.mass * Math.abs(m.to - m.from))),
  };
}

/* Aggressive execution pressure */

export function pressure(frames: Frame[], halfLife: number) {
  const keep = retention(halfLife);
  let b = new Array<number>(LEVELS).fill(0);
  let s = new Array<number>(LEVELS).fill(0);
  return frames.map((f) => {
    b = b.map((v, i) => v * keep + f.buy[i]);
    s = s.map((v, i) => v * keep + f.sell[i]);
    return { buy: b, sell: s };
  });
}

/* Absorption: evaluated only when `horizon` later steps exist */

export type Response = {
  step: number;
  side: "buy" | "sell";
  quantity: number;
  status: "ready" | "pending" | "invalid";
  /** Mid movement in the direction of the aggressor, in ticks. */
  displacement: number | null;
  score: number | null;
  consumed: number;
  replenished: number;
  withdrawn: number;
};
/** Units of flow per tick of movement at which the score is one half. */
export const KAPPA = 10;
export function responses(frames: Frame[], horizon: number): Response[] {
  return frames.flatMap((f) => {
    const buy = sum(f.buy);
    const sell = sum(f.sell);
    if (buy === sell) return [];
    const side = buy > sell ? ("buy" as const) : ("sell" as const);
    const quantity = Math.abs(buy - sell);
    const window = frames.slice(f.step, f.step + horizon + 1);
    const before = frames[f.step - 1];
    const after = frames[f.step + horizon];
    let status: Response["status"] = "ready";
    if (!after) status = "pending";
    else if (
      before?.mid == null ||
      after.mid === null ||
      window.some((w) => !w.valid)
    )
      status = "invalid";
    const displacement =
      status === "ready"
        ? (side === "buy" ? 1 : -1) * (after.mid! - before.mid!)
        : null;
    const total = (key: "consumed" | "replenished" | "withdrawn") =>
      sum(window.map((w) => sum(w[key])));
    return [
      {
        step: f.step,
        side,
        quantity,
        status,
        displacement,
        score:
          displacement === null
            ? null
            : quantity / (quantity + KAPPA * Math.max(0, displacement)),
        consumed: total("consumed"),
        replenished: total("replenished"),
        withdrawn: total("withdrawn"),
      },
    ];
  });
}

/* Market clocks */

export const clockNames = {
  time: "Physical time (s)",
  trades: "Trade count",
  volume: "Traded volume",
  notional: "Traded notional",
  updates: "Book updates",
  variation: "Price variation (ticks)",
  turnover: "Liquidity turnover",
  surprisal: "Surprisal (bits)",
} as const;
export type Clock = keyof typeof clockNames;
/** Fixed tick thresholds: chosen in advance, never from the run's totals. */
export const clockThresholds: Record<Clock, number> = {
  time: 10,
  trades: 15,
  volume: 80,
  notional: 8000,
  updates: 100,
  variation: 3,
  turnover: 150,
  surprisal: 30,
};

export function clocks(frames: Frame[]) {
  const counts = new Map<string, number>();
  let seen = 0;
  let last: number | null = null;
  const increments = frames.map((f): Record<Clock, number> => {
    let surprisal = 0;
    for (const t of f.trades) {
      const key = t.side + (t.size > 5 ? "large" : "small");
      // Laplace-smoothed frequency of earlier trades only.
      surprisal -= Math.log2(((counts.get(key) ?? 0) + 1) / (seen + 4));
      counts.set(key, (counts.get(key) ?? 0) + 1);
      seen++;
    }
    const variation =
      f.mid !== null && last !== null ? Math.abs(f.mid - last) : 0;
    if (f.valid) last = f.mid;
    else last = null;
    return {
      time: 1,
      trades: f.trades.length,
      volume: sum(f.trades.map((t) => t.size)),
      notional: sum(f.trades.map((t) => t.size * t.price)),
      updates: f.updates,
      variation,
      turnover: sum(f.consumed) + sum(f.withdrawn) + sum(f.added),
      surprisal,
    };
  });
  const total = {} as Record<Clock, number[]>;
  for (const key of Object.keys(clockNames) as Clock[]) {
    let c = 0;
    total[key] = increments.map((i) => (c += i[key]));
  }
  return { increments, total };
}
/** Steps at which a cumulative clock crosses a multiple of its threshold. */
export function ticks(total: number[], threshold: number) {
  return total.flatMap((v, i) =>
    Math.floor(v / threshold) > Math.floor((total[i - 1] ?? 0) / threshold)
      ? [i]
      : [],
  );
}
/** Rate over the last h steps divided by the rate over the K*h before them. */
export function relativeVelocity(inc: number[], h = 10, k = 4): Series {
  return inc.map((_, t) => {
    if (t + 1 < (k + 1) * h) return null;
    const now = sum(inc.slice(t - h + 1, t + 1));
    const base = sum(inc.slice(t - (k + 1) * h + 1, t - h + 1)) / k;
    return base ? now / base : null;
  });
}

/* Feature state */

export const topDepth = (f: Frame, side: "bid" | "ask", levels = 5) => {
  const best = side === "bid" ? f.bestBid : f.bestAsk;
  if (best === null) return null;
  let total = 0;
  for (let k = 0; k < levels; k++) {
    const i = best - LOW + (side === "bid" ? -k : k);
    total += f.depth[i] ?? 0;
  }
  return total;
};

export const baseFeatures = {
  buyVolume: ["Order flow", "Buy volume"],
  sellVolume: ["Order flow", "Sell volume"],
  signed: ["Order flow", "Signed volume"],
  trades: ["Intensity", "Trade count"],
  updates: ["Intensity", "Book updates"],
  depth: ["Liquidity", "Top-5 depth"],
  imbalance: ["Liquidity", "Depth imbalance"],
  added: ["Liquidity", "Additions"],
  consumed: ["Absorption", "Consumption"],
  replenished: ["Absorption", "Replenishment"],
  withdrawn: ["Toxicity", "Withdrawals"],
  spread: ["Spatial structure", "Spread"],
  move: ["Volatility", "Mid change"],
  range: ["Volatility", "Absolute mid change"],
} as const;
export type FeatureId = keyof typeof baseFeatures;
export const featureIds = Object.keys(baseFeatures) as FeatureId[];

export function baseSeries(frames: Frame[]): Record<FeatureId, Series> {
  const column = (get: (f: Frame, prev?: Frame) => number | null): Series =>
    frames.map((f, i) => (f.valid ? get(f, frames[i - 1]) : null));
  const move = (f: Frame, p?: Frame) =>
    f.mid === null || p?.mid == null ? null : f.mid - p.mid;
  return {
    buyVolume: column((f) => sum(f.buy)),
    sellVolume: column((f) => sum(f.sell)),
    signed: column((f) => sum(f.buy) - sum(f.sell)),
    trades: column((f) => f.trades.length),
    updates: column((f) => f.updates),
    depth: column((f) => {
      const b = topDepth(f, "bid");
      const a = topDepth(f, "ask");
      return a === null || b === null ? null : a + b;
    }),
    imbalance: column((f) => {
      const b = topDepth(f, "bid");
      const a = topDepth(f, "ask");
      return a === null || b === null || a + b === 0 ? null : (b - a) / (a + b);
    }),
    added: column((f) => sum(f.added)),
    consumed: column((f) => sum(f.consumed)),
    replenished: column((f) => sum(f.replenished)),
    withdrawn: column((f) => sum(f.withdrawn)),
    spread: column((f) =>
      f.bestAsk === null || f.bestBid === null ? null : f.bestAsk - f.bestBid,
    ),
    move: column(move),
    range: column((f, p) => {
      const m = move(f, p);
      return m === null ? null : Math.abs(m);
    }),
  };
}

/** Trailing mean; null until the window is full and wholly observed. */
export function rolling(values: Series, window: number): Series {
  return values.map((_, i) => {
    if (i + 1 < window) return null;
    const part = values.slice(i - window + 1, i + 1);
    return part.includes(null) ? null : mean(part as number[]);
  });
}

export const horizons = [1, 5, 10, 20, 40];
export type Feature = {
  id: string;
  family: string;
  name: string;
  values: Series;
};
export function featureBank(frames: Frame[]): Feature[] {
  const base = baseSeries(frames);
  return featureIds.flatMap((id) =>
    horizons.flatMap((h) => {
      const level = rolling(base[id], h);
      const change = level.map((v, i) => {
        const p = level[i - h];
        return v === null || p === null || p === undefined ? null : v - p;
      });
      const [family, name] = baseFeatures[id];
      return [
        {
          id: `${id}.${h}`,
          family,
          name: `${name}, ${h}s mean`,
          values: level,
        },
        {
          id: `${id}.d${h}`,
          family,
          name: `${name}, ${h}s change`,
          values: change,
        },
      ];
    }),
  );
}

export const normalizations = {
  percentile: "Causal percentile rank",
  robust: "Causal robust z-score",
  linear: "Linear over past range",
} as const;
export type Normalization = keyof typeof normalizations;
const median = (a: number[]) => {
  const s = [...a].sort((x, y) => x - y);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
/** Map to [-1, 1] using each value's own past only. */
export function normalize(values: Series, how: Normalization): Series {
  const past: number[] = [];
  return values.map((v) => {
    if (v === null) return null;
    past.push(v);
    if (past.length < 5) return null;
    if (how === "percentile") {
      const below = past.filter((p) => p < v).length;
      const equal = past.filter((p) => p === v).length;
      return (2 * (below + equal / 2)) / past.length - 1;
    }
    if (how === "robust") {
      const m = median(past);
      const mad = median(past.map((p) => Math.abs(p - m)));
      if (!mad) return v === m ? 0 : Math.sign(v - m);
      return Math.max(-1, Math.min(1, (v - m) / (1.4826 * mad * 3)));
    }
    const lo = Math.min(...past);
    const hi = Math.max(...past);
    return hi === lo ? 0 : (2 * (v - lo)) / (hi - lo) - 1;
  });
}

/** Greedy nearest-neighbour ordering, so that similar rows sit together. */
export function orderBySimilarity(rows: Series[]) {
  if (!rows.length) return [];
  const distance = (a: Series, b: Series) => {
    let s = 0;
    let n = 0;
    for (let i = 0; i < a.length; i++) {
      const x = a[i];
      const y = b[i];
      if (x === null || y === null) continue;
      s += (x - y) ** 2;
      n++;
    }
    return n ? s / n : Infinity;
  };
  const left = new Set(rows.map((_, i) => i));
  const order = [0];
  left.delete(0);
  while (left.size) {
    const from = rows[order[order.length - 1]];
    let best = -1;
    let score = Infinity;
    for (const i of left) {
      const d = distance(from, rows[i]);
      if (best < 0 || d < score) {
        best = i;
        score = d;
      }
    }
    order.push(best);
    left.delete(best);
  }
  return order;
}

/* State vectors, projections, recurrence, analogues */

export const stateFeatures: FeatureId[] = [
  "signed",
  "imbalance",
  "depth",
  "updates",
  "trades",
  "range",
  "move",
  "withdrawn",
];
/** Steps used to fit scales and axes; fixed in advance. */
export const WARMUP = 35;

/**
 * Smoothed features standardized with the mean and deviation of the warm-up
 * steps, then frozen. Rows before the end of warm-up use a fit that was not yet
 * available then, so they are returned as null when `fit` is `warmup`.
 * `fit: "all"` is an offline view that uses the whole input.
 */
export function stateVectors(
  frames: Frame[],
  fit: "warmup" | "all" = "warmup",
  ids: FeatureId[] = stateFeatures,
): (number[] | null)[] {
  const base = baseSeries(frames);
  const columns = ids.map((id) => {
    const smooth = rolling(base[id], 5);
    const sample = present(fit === "all" ? smooth : smooth.slice(0, WARMUP));
    const m = mean(sample);
    const d = Math.sqrt(mean(sample.map((v) => (v - m) ** 2))) || 1;
    const ready = fit === "all" || frames.length >= WARMUP;
    return smooth.map((v, i) =>
      v === null || !ready || (fit === "warmup" && i < WARMUP - 1)
        ? null
        : Math.max(-6, Math.min(6, (v - m) / d)),
    );
  });
  return frames.map((_, t) => {
    const row = columns.map((c) => c[t]);
    return row.includes(null) ? null : (row as number[]);
  });
}

export const distance = (a: number[], b: number[]) =>
  Math.sqrt(sum(a.map((v, i) => (v - b[i]) ** 2)));

/** Two leading principal components by power iteration with deflation. */
export function principalAxes(rows: number[][]) {
  const n = rows[0]?.length ?? 0;
  const centre = Array.from({ length: n }, (_, j) =>
    mean(rows.map((r) => r[j])),
  );
  const x = rows.map((r) => r.map((v, j) => v - centre[j]));
  const cov = Array.from({ length: n }, (_, a) =>
    Array.from({ length: n }, (_, b) => mean(x.map((r) => r[a] * r[b]))),
  );
  const trace = sum(cov.map((r, i) => r[i]));
  const axes: number[][] = [];
  const values: number[] = [];
  for (let k = 0; k < 2; k++) {
    let v = Array.from({ length: n }, (_, i) => 1 + i / 10);
    let lambda = 0;
    for (let it = 0; it < 200; it++) {
      const w = cov.map((r) => sum(r.map((c, j) => c * v[j])));
      lambda = Math.hypot(...w);
      if (!lambda) break;
      v = w.map((c) => c / lambda);
    }
    // A fixed sign convention keeps the picture stable between replays.
    const lead = v.reduce(
      (best, c, i) => (Math.abs(c) > Math.abs(v[best]) ? i : best),
      0,
    );
    if (v[lead] < 0) v = v.map((c) => -c);
    axes.push(v);
    values.push(lambda);
    for (let a = 0; a < n; a++)
      for (let b = 0; b < n; b++) cov[a][b] -= lambda * v[a] * v[b];
  }
  return {
    axes,
    explained: values.map((v) => (trace ? v / trace : 0)),
    project: (r: number[]) =>
      axes.map((a) => sum(a.map((c, j) => c * (r[j] - centre[j])))),
  };
}

export function recurrence(
  x: (number[] | null)[],
  y: (number[] | null)[],
  epsilon: number,
  theiler: number,
) {
  const cross = x !== y;
  return x.map((a, i) =>
    y.map((b, j) => {
      if (!a || !b || (!cross && Math.abs(i - j) <= theiler)) return null;
      return distance(a, b) <= epsilon ? 1 : 0;
    }),
  );
}
/** Recurrence rate, determinism and laminarity of a recurrence matrix. */
export function quantify(r: (number | null)[][], minimum = 2) {
  let points = 0;
  let defined = 0;
  for (const column of r)
    for (const v of column) {
      if (v === null) continue;
      defined++;
      points += v;
    }
  const lines = (cells: (number | null | undefined)[]) => {
    let run = 0;
    let total = 0;
    for (const v of [...cells, 0]) {
      if (v === 1) run++;
      else {
        if (run >= minimum) total += run;
        run = 0;
      }
    }
    return total;
  };
  const n = r.length;
  const m = r[0]?.length ?? 0;
  let diagonal = 0;
  for (let k = 1 - m; k < n; k++)
    diagonal += lines(
      Array.from({ length: m }, (_, j) => r[j + k]?.[j] ?? null),
    );
  const vertical = sum(r.map((c) => lines(c)));
  return {
    rate: defined ? points / defined : null,
    determinism: points ? diagonal / points : null,
    laminarity: points ? vertical / points : null,
  };
}

/**
 * Past observations nearest to the one at `query`. A candidate must be at least
 * `separation` steps before the query and its neighbours, and its outcome
 * window must already have finished, so nothing later than `query` is used.
 */
export function analogues(
  x: (number[] | null)[],
  query: number,
  {
    k = 5,
    separation = 8,
    horizon = 10,
    length = 1,
  }: {
    k?: number;
    separation?: number;
    horizon?: number;
    length?: number;
  } = {},
) {
  const window = (end: number) => x.slice(end - length + 1, end + 1);
  const q = window(query);
  if (query - length + 1 < 0 || q.some((v) => !v)) return [];
  const found: { step: number; distance: number }[] = [];
  const last = query - Math.max(separation, horizon);
  for (let t = length - 1; t <= last; t++) {
    const w = window(t);
    if (w.some((v) => !v)) continue;
    found.push({
      step: t,
      distance: mean(w.map((v, i) => distance(v!, q[i]!))),
    });
  }
  found.sort((a, b) => a.distance - b.distance || a.step - b.step);
  const chosen: typeof found = [];
  for (const c of found) {
    if (chosen.length >= k) break;
    if (chosen.every((o) => Math.abs(o.step - c.step) >= separation))
      chosen.push(c);
  }
  return chosen;
}
export const outcome = (frames: Frame[], step: number, horizon: number) => {
  const a = frames[step]?.mid;
  const b = frames[step + horizon]?.mid;
  return a == null || b == null ? null : b - a;
};

/* Spatial support and resistance across memory horizons */

export function smooth(profile: number[], sigma: number) {
  if (!sigma) return profile;
  const reach = Math.ceil(3 * sigma);
  return profile.map((_, i) => {
    let s = 0;
    let w = 0;
    for (let k = -reach; k <= reach; k++) {
      if (profile[i + k] === undefined) continue;
      const g = Math.exp(-(k * k) / (2 * sigma * sigma));
      s += g * profile[i + k];
      w += g;
    }
    return s / w;
  });
}
export function peaks(profile: number[], share = 0.4) {
  const top = Math.max(0, ...profile);
  return profile.flatMap((v, i) =>
    v > 0 &&
    v >= share * top &&
    v > (profile[i - 1] ?? 0) &&
    v >= (profile[i + 1] ?? 0)
      ? [i]
      : [],
  );
}

/* New concepts */

/** Depth at a price around each consumption, as a share of depth before it. */
export function refillTraces(
  frames: Frame[],
  span = 15,
  minimum = 5,
): {
  step: number;
  price: number;
  eaten: number;
  trace: Series;
  recovered: number | null;
}[] {
  return frames.flatMap((f) =>
    f.consumed.flatMap((eaten, i) => {
      const before = frames[f.step - 1]?.depth[i];
      if (eaten < minimum || !before) return [];
      const trace: Series = Array.from({ length: span }, (_, k) => {
        const q = frames[f.step + k]?.depth[i];
        return q === null || q === undefined ? null : q / before;
      });
      const at = trace.findIndex((v) => v !== null && v >= 0.8);
      return [
        {
          step: f.step,
          price: LOW + i,
          eaten,
          trace,
          recovered: at < 0 ? null : at,
        },
      ];
    }),
  );
}

/**
 * 0-dimensional superlevel-set persistence of a one-dimensional profile: each
 * peak is born at its height and dies where it merges into a higher one.
 */
export function barcode(profile: number[]) {
  const order = profile
    .map((v, i) => i)
    .sort((a, b) => profile[b] - profile[a] || a - b);
  const parent = new Array<number>(profile.length).fill(-1);
  const root = (i: number): number =>
    parent[i] === i ? i : (parent[i] = root(parent[i]));
  const bars: { peak: number; birth: number; death: number }[] = [];
  for (const i of order) {
    parent[i] = i;
    for (const j of [i - 1, i + 1]) {
      if (parent[j] === undefined || parent[j] < 0) continue;
      let a = root(i);
      let b = root(j);
      if (a === b) continue;
      // The component with the higher peak survives the merge.
      if (profile[b] > profile[a] || (profile[b] === profile[a] && b < a))
        [a, b] = [b, a];
      if (profile[b] > profile[i])
        bars.push({ peak: b, birth: profile[b], death: profile[i] });
      parent[b] = a;
    }
  }
  if (order.length)
    bars.push({ peak: order[0], birth: profile[order[0]], death: 0 });
  return bars.sort((a, b) => b.birth - b.death - (a.birth - a.death));
}

export const periods = [2, 3, 4, 5, 6, 8, 10, 12, 16, 20, 24];
/** Trailing-window Fourier amplitude at each period, mean removed. */
export function spectrogram(values: number[], window = 48): Grid {
  return values.map((_, t) => {
    if (t + 1 < window) return periods.map(() => null);
    const part = values.slice(t - window + 1, t + 1);
    const m = mean(part);
    return periods.map((p) => {
      let re = 0;
      let im = 0;
      part.forEach((v, k) => {
        const a = (2 * Math.PI * (t - window + 1 + k)) / p;
        re += (v - m) * Math.cos(a);
        im += (v - m) * Math.sin(a);
      });
      return (2 * Math.hypot(re, im)) / window;
    });
  });
}

/** Displayed quantity folded on a candidate period, with its phase strength. */
export function fold(values: number[], period: number) {
  const bins = new Array<number>(period).fill(0);
  values.forEach((v, t) => (bins[t % period] += v));
  const total = sum(bins);
  const angle = (k: number) => (2 * Math.PI * k) / period;
  const re = sum(bins.map((v, k) => v * Math.cos(angle(k))));
  const im = sum(bins.map((v, k) => v * Math.sin(angle(k))));
  return {
    bins,
    strength: total ? Math.hypot(re, im) / total : null,
    phase: ((Math.atan2(im, re) / (2 * Math.PI) + 1) % 1) * period,
  };
}

/** depth(t) - depth(t-1) = added - consumed - withdrawn + entered - exited */
export function budget(frames: Frame[]) {
  return frames.map((f) => ({
    depth: sum(f.depth.map((v) => v ?? 0)),
    added: sum(f.added),
    consumed: sum(f.consumed),
    withdrawn: sum(f.withdrawn),
    coverage: f.entered - f.exited,
  }));
}

/** Cumulative signed volume against mid; the area a closed path encloses. */
export function hysteresis(frames: Frame[], from: number) {
  let q = 0;
  const path = frames.slice(from).flatMap((f) => {
    q += sum(f.buy) - sum(f.sell);
    return f.mid === null ? [] : [{ step: f.step, x: q, y: f.mid }];
  });
  let area = 0;
  path.forEach((a, i) => {
    const b = path[(i + 1) % path.length];
    area += a.x * b.y - b.x * a.y;
  });
  return { path, area: area / 2 };
}

/** Change of depth along time and along price; null next to missing data. */
export function gradients(frames: Frame[]) {
  return frames.map((f, t) =>
    f.depth.map((q, i) => {
      const before = frames[t - 1]?.depth[i];
      const up = f.depth[i + 1];
      const down = f.depth[i - 1];
      if (q === null || before == null || up == null || down == null)
        return null;
      return { time: q - before, price: (up - down) / 2 };
    }),
  );
}

/** Depth now, split by how long each level has been occupied. */
export const cohorts = [
  [1, 3],
  [4, 10],
  [11, 30],
  [31, Infinity],
] as const;
export function agePyramid(episodes: Episode[], frame: Frame) {
  const table = cohorts.map(() => ({ bid: 0, ask: 0, censored: 0 }));
  for (const e of episodes) {
    if (e.end !== "open") continue;
    const q = frame.depth[e.price - LOW];
    if (!q) continue;
    const age = lifetime(e);
    const row = table[cohorts.findIndex(([a, b]) => age >= a && age <= b)];
    row[e.side] += q;
    if (e.unknownStart) row.censored += q;
  }
  return table;
}

/** Seconds since each price last traded; null if it has not traded. */
export function sinceTrade(frames: Frame[]): Grid {
  const last = new Array<number | null>(LEVELS).fill(null);
  return frames.map((f) =>
    last.map((v, i) => {
      if (f.buy[i] + f.sell[i] > 0) last[i] = f.step;
      const at = last[i];
      return at === null ? null : f.step - at;
    }),
  );
}

/**
 * Mean depth change at prices relative to a large execution, by lag. Positive
 * lags are used only where the later frame has already been observed.
 */
export function triggeredAverage(
  frames: Frame[],
  minimum: number,
  lags = 8,
  reach = 5,
) {
  const events = frames.flatMap((f) =>
    f.trades
      .filter((t) => t.size >= minimum)
      .map((t) => ({ step: f.step, ...t })),
  );
  const grid = Array.from({ length: 2 * lags + 1 }, (_, c) =>
    Array.from({ length: 2 * reach + 1 }, (_, r) => {
      const changes = events.flatMap((e) => {
        // Offsets point in the aggressor's direction of travel.
        const sign = e.side === "buy" ? 1 : -1;
        const i = e.price - LOW + sign * (r - reach);
        const base = frames[e.step - 1]?.depth[i];
        const now = frames[e.step + c - lags]?.depth[i];
        return base == null || now == null ? [] : [now - base];
      });
      return changes.length ? mean(changes) : null;
    }),
  );
  return { grid, events: events.length, lags, reach };
}

/** Trailing correlation of signed flow with the mid change `lag` steps later. */
export function correlogram(frames: Frame[], window = 30, lags = 8): Grid {
  const base = baseSeries(frames);
  return frames.map((_, t) =>
    Array.from({ length: 2 * lags + 1 }, (_, r) => {
      const lag = r - lags;
      const pairs: [number, number][] = [];
      for (let s = t - window + 1; s <= t; s++) {
        const u = s - lag;
        const a = u >= 0 && u <= t ? base.signed[u] : null;
        const b = s >= 0 ? base.move[s] : null;
        if (a != null && b != null) pairs.push([a, b]);
      }
      if (pairs.length < window / 2) return null;
      const ma = mean(pairs.map((p) => p[0]));
      const mb = mean(pairs.map((p) => p[1]));
      const cov = sum(pairs.map(([a, b]) => (a - ma) * (b - mb)));
      const va = sum(pairs.map(([a]) => (a - ma) ** 2));
      const vb = sum(pairs.map(([, b]) => (b - mb) ** 2));
      return va && vb ? cov / Math.sqrt(va * vb) : null;
    }),
  );
}

/** Sum prices into buckets of `size` ticks; unobserved only if all are. */
export function bucket(column: (number | null)[], size: number) {
  return Array.from({ length: Math.ceil(column.length / size) }, (_, b) => {
    const part = present(column.slice(b * size, (b + 1) * size));
    return part.length ? sum(part) : null;
  });
}
/** Mean of observed values over consecutive columns of width `size`. */
export function bin(grid: Grid, size: number): Grid {
  if (size <= 1) return grid;
  return Array.from({ length: Math.ceil(grid.length / size) }, (_, b) => {
    const part = grid.slice(b * size, (b + 1) * size);
    return part[0].map((_, r) => {
      const v = present(part.map((c) => c[r]));
      return v.length ? mean(v) : null;
    });
  });
}
