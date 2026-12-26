// Zone detection on a one-dimensional mass profile indexed by price tick.
// Website demonstration code, not the proposed Rust engine.
//
// `v[i]` is non-negative mass at tick `i`. Outside the array the price is not
// observed, which is not the same as zero. Every function is deterministic.

export type Zone = {
  lower: number;
  upper: number;
  /** Midpoint of the boundaries. */
  center: number;
  /** Mass-weighted price, null when the zone holds no mass. */
  weighted: number | null;
  /** Number of ticks, upper - lower + 1. */
  width: number;
  /** Price of the largest mass, lowest price on a tie. */
  peakPrice: number;
  peak: number;
  mass: number;
};

/** Label per tick: 0 is no zone, 1.. numbers zones from the lowest price. */
export type Labels = number[];

export const total = (v: number[]) => v.reduce((a, b) => a + b, 0);

export function zonesOf(v: number[], labels: Labels, origin = 0): Zone[] {
  const found = new Map<number, number[]>();
  labels.forEach((label, i) => {
    if (label) found.set(label, [...(found.get(label) ?? []), i]);
  });
  return [...found.values()]
    .map((ids) => {
      const lower = ids[0];
      const upper = ids[ids.length - 1];
      let peakAt = lower;
      let mass = 0;
      let moment = 0;
      for (const i of ids) {
        mass += v[i];
        moment += i * v[i];
        if (v[i] > v[peakAt]) peakAt = i;
      }
      return {
        lower: lower + origin,
        upper: upper + origin,
        center: (lower + upper) / 2 + origin,
        weighted: mass > 0 ? moment / mass + origin : null,
        width: upper - lower + 1,
        peakPrice: peakAt + origin,
        peak: v[peakAt],
        mass,
      };
    })
    .sort((a, b) => a.lower - b.lower);
}

/** Runs of true ticks, joining runs separated by at most `gap` false ticks. */
export function runs(mask: boolean[], gap = 0): Labels {
  const labels = mask.map(() => 0);
  let zone = 0;
  let last = -Infinity;
  mask.forEach((on, i) => {
    if (!on) return;
    if (i - last - 1 > gap) zone++;
    else for (let k = last + 1; k < i; k++) labels[k] = zone;
    labels[i] = zone;
    last = i;
  });
  return labels;
}

/** Ticks with mass at least `theta` times the largest mass. */
export function threshold(v: number[], theta: number, gap = 0): Labels {
  const max = Math.max(0, ...v);
  return runs(
    v.map((x) => max > 0 && x >= theta * max),
    gap,
  );
}

/**
 * Interior peaks: strictly larger than every tick within `radius` below and
 * at least as large as every tick within `radius` above. The two end ticks
 * are never peaks because one side of them is unobserved.
 */
export function peaks(v: number[], radius = 1): number[] {
  const out: number[] = [];
  for (let i = 1; i < v.length - 1; i++) {
    let is = v[i] > 0;
    for (let k = 1; k <= radius && is; k++) {
      if (i - k >= 0 && v[i - k] >= v[i]) is = false;
      if (i + k < v.length && v[i + k] > v[i]) is = false;
    }
    // A plateau that rises again further up is a shoulder, not a peak.
    let j = i + 1;
    while (j < v.length && v[j] === v[i]) j++;
    if (is && j < v.length && v[j] < v[i]) out.push(i);
  }
  return out;
}

/** Height above the higher of the two lowest points reached before higher ground. */
export function prominence(v: number[], i: number): number {
  const side = (step: number) => {
    let low = v[i];
    for (let k = i + step; k >= 0 && k < v.length && v[k] <= v[i]; k += step)
      low = Math.min(low, v[k]);
    return low;
  };
  return v[i] - Math.max(side(-1), side(1));
}

const gauss = (u: number) => Math.exp(-0.5 * u * u) / Math.sqrt(2 * Math.PI);

/** Kernel density of weighted ticks, evaluated at every tick. */
export function kde(v: number[], h: number | number[]): number[] {
  const mass = total(v);
  return v.map((_, j) =>
    mass > 0
      ? v.reduce((sum, m, i) => {
          const hi = typeof h === "number" ? h : h[i];
          return m > 0 ? sum + (m * gauss((j - i) / hi)) / hi : sum;
        }, 0) / mass
      : 0,
  );
}

/** Truncated Gaussian smoothing, renormalized over observed ticks. */
export function smooth(v: number[], sigma: number): number[] {
  if (sigma <= 0) return [...v];
  const r = Math.ceil(3 * sigma);
  return v.map((_, j) => {
    let sum = 0;
    let weight = 0;
    for (let i = Math.max(0, j - r); i <= Math.min(v.length - 1, j + r); i++) {
      const w = gauss((j - i) / sigma);
      sum += w * v[i];
      weight += w;
    }
    return sum / weight;
  });
}

/** Local maxima of a density on its grid, end ticks included. */
export function modes(f: number[]): number[] {
  return f.flatMap((x, i) =>
    x > 0 && x > (f[i - 1] ?? -1) && x >= (f[i + 1] ?? -1) ? [i] : [],
  );
}

/** Abramson bandwidths: h0 * sqrt(g / pilot) at every occupied tick. */
export function adaptiveBandwidth(v: number[], h0: number): number[] {
  const pilot = kde(v, h0);
  const mass = total(v);
  const g = Math.exp(
    v.reduce((s, m, i) => (m > 0 ? s + m * Math.log(pilot[i]) : s), 0) /
      (mass || 1),
  );
  return v.map((m, i) => (m > 0 ? h0 * Math.sqrt(g / pilot[i]) : h0));
}

/** Weighted Gaussian mean shift from every occupied tick. */
export function meanShift(
  v: number[],
  h: number,
  tolerance = 1e-7,
): { labels: Labels; modes: number[] } {
  const ends = v.map((m, start) => {
    if (m <= 0) return null;
    let x = start;
    for (let n = 0; n < 500; n++) {
      let top = 0;
      let bottom = 0;
      v.forEach((w, i) => {
        if (w <= 0) return;
        const k = w * gauss((x - i) / h);
        top += k * i;
        bottom += k;
      });
      const next = top / bottom;
      if (Math.abs(next - x) < tolerance) return next;
      x = next;
    }
    return x;
  });
  const found: number[] = [];
  const labels = ends.map((x) => {
    if (x === null) return 0;
    let at = found.findIndex((m) => Math.abs(m - x) <= h / 2);
    if (at < 0) at = found.push(x) - 1;
    return at + 1;
  });
  return { labels, modes: found };
}

/**
 * Weighted DBSCAN on a line. An occupied tick is a core tick when the mass
 * within `eps` of it is at least `minMass`. A border tick within reach of two
 * clusters goes to the lower-priced one; other ticks are noise (label 0).
 */
export function dbscan(v: number[], eps: number, minMass: number): Labels {
  const near = (i: number, j: number) => Math.abs(i - j) <= eps;
  const core = v.map(
    (m, i) =>
      m > 0 && v.reduce((s, w, j) => (near(i, j) ? s + w : s), 0) >= minMass,
  );
  const labels = v.map(() => 0);
  let cluster = 0;
  let last = -Infinity;
  core.forEach((is, i) => {
    if (!is) return;
    if (!near(i, last)) cluster++;
    labels[i] = cluster;
    last = i;
  });
  v.forEach((m, i) => {
    if (m <= 0 || labels[i]) return;
    const j = core.findIndex((is, k) => is && near(i, k));
    if (j >= 0) labels[i] = labels[j];
  });
  return labels;
}

/**
 * Agglomerate neighbouring occupied ticks by Ward's criterion (the increase in
 * weighted squared distance to the cluster mean) while it is at most `cut`.
 */
export function ward(v: number[], cut: number): Labels {
  type C = { ids: number[]; w: number; mu: number };
  const list: C[] = v.flatMap((m, i) =>
    m > 0 ? [{ ids: [i], w: m, mu: i }] : [],
  );
  for (;;) {
    let best = -1;
    let cost = Infinity;
    for (let k = 0; k + 1 < list.length; k++) {
      const a = list[k];
      const b = list[k + 1];
      const d = ((a.w * b.w) / (a.w + b.w)) * (a.mu - b.mu) ** 2;
      if (d < cost) [best, cost] = [k, d];
    }
    if (best < 0 || cost > cut) break;
    const [a, b] = [list[best], list[best + 1]];
    const w = a.w + b.w;
    list.splice(best, 2, {
      ids: [...a.ids, ...b.ids],
      w,
      mu: (a.w * a.mu + b.w * b.mu) / w,
    });
  }
  const labels = v.map(() => 0);
  list.forEach((c, k) => c.ids.forEach((i) => (labels[i] = k + 1)));
  return labels;
}

/**
 * Watershed of the inverted profile: visit ticks from the largest mass down.
 * A tick joining two basins merges them when the lower peak stands less than
 * `depth` above it; otherwise it goes to the basin with the higher peak.
 * Ticks below `floor` belong to no basin.
 */
export function watershed(v: number[], depth: number, floor = 0): Labels {
  const parent: number[] = v.map(() => -1);
  const find = (i: number): number =>
    parent[i] === i ? i : (parent[i] = find(parent[i]));
  const order = v
    .map((_, i) => i)
    .filter((i) => v[i] > floor)
    .sort((a, b) => v[b] - v[a] || a - b);
  for (const i of order) {
    const near = [i - 1, i + 1]
      .filter((j) => j >= 0 && j < v.length && parent[j] >= 0)
      .map(find);
    if (!near.length) {
      parent[i] = i;
      continue;
    }
    // Basin roots are their peaks. Highest first, lowest price on a tie.
    near.sort((a, b) => v[b] - v[a] || a - b);
    parent[i] = near[0];
    for (const other of near.slice(1))
      if (v[other] - v[i] < depth) parent[other] = near[0];
  }
  const names = new Map<number, number>();
  return v.map((_, i) => {
    if (parent[i] < 0) return 0;
    const root = find(i);
    if (!names.has(root)) names.set(root, names.size + 1);
    return names.get(root)!;
  });
}

/**
 * Follow each mode of the finest bandwidth to coarser ones: it survives a
 * scale while that scale has a mode within that bandwidth of its position.
 */
export function scaleSurvival(
  v: number[],
  bandwidths: number[],
): { price: number; scales: number }[] {
  const levels = bandwidths.map((h) => modes(kde(v, h)));
  return (levels[0] ?? []).map((price) => {
    let at = price;
    let scales = 1;
    for (let k = 1; k < levels.length; k++) {
      const next = levels[k]
        .filter((m) => Math.abs(m - at) <= bandwidths[k])
        .sort((a, b) => Math.abs(a - at) - Math.abs(b - at))[0];
      if (next === undefined) break;
      at = next;
      scales++;
    }
    return { price, scales };
  });
}

export type Tracked = Zone & {
  id: number;
  /** Coordinate at which this identity was first emitted. */
  born: number;
};

/**
 * Causal identity: a new zone takes the id of the previous zone it overlaps
 * most, each old id is given once (largest overlap first, then older id), and
 * a zone with no predecessor gets a fresh id. Earlier output is never edited.
 */
export function trackZones(
  previous: Tracked[],
  next: Zone[],
  at: number,
  nextId: number,
): { zones: Tracked[]; nextId: number } {
  const pairs = next.flatMap((z, i) =>
    previous.flatMap((p) => {
      const overlap =
        Math.min(z.upper, p.upper) - Math.max(z.lower, p.lower) + 1;
      return overlap > 0 ? [{ i, p, overlap }] : [];
    }),
  );
  pairs.sort((a, b) => b.overlap - a.overlap || a.p.id - b.p.id || a.i - b.i);
  const owner = new Map<number, Tracked>();
  const used = new Set<number>();
  for (const { i, p } of pairs)
    if (!owner.has(i) && !used.has(p.id)) {
      owner.set(i, p);
      used.add(p.id);
    }
  const zones = next.map((z, i) => {
    const p = owner.get(i);
    return { ...z, id: p ? p.id : nextId++, born: p ? p.born : at };
  });
  return { zones, nextId };
}
