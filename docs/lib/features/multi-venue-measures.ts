// Reference calculations for the worked examples on the multi-venue feature
// pages. Website code for checking the arithmetic; it is not an engine.

export const sum = (x: readonly number[]) => x.reduce((a, b) => a + b, 0);
export const avg = (x: readonly number[]) => sum(x) / x.length;

/** Population standard deviation. */
export const sd = (x: readonly number[]) => {
  const m = avg(x);
  return Math.sqrt(avg(x.map((v) => (v - m) ** 2)));
};

export const shares = (x: readonly number[]) => {
  const total = sum(x);
  return x.map((v) => v / total);
};
/** Herfindahl index of non-negative amounts. */
export const hhi = (x: readonly number[]) => sum(shares(x).map((p) => p * p));
/** Shannon entropy of non-negative amounts divided by ln(n). */
export const entropy = (x: readonly number[]) =>
  -sum(shares(x).map((p) => (p > 0 ? p * Math.log(p) : 0))) /
  Math.log(x.length);

export const imbalance = (buy: number, sell: number) =>
  (buy - sell) / (buy + sell);

/** Share of values whose absolute size reaches `min` and have the sign `s`. */
export const breadth = (x: readonly number[], min: number, s = 1) =>
  x.filter((v) => v * s >= min).length / x.length;

/** One best-quote update: [bid, bidSize, ask, askSize] before and after. */
export function ofi(prev: number[], next: number[]) {
  const [pb, qb, pa, qa] = prev;
  const [nb, nqb, na, nqa] = next;
  return (
    (nb >= pb ? nqb : 0) -
    (nb <= pb ? qb : 0) -
    (na <= pa ? nqa : 0) +
    (na >= pa ? qa : 0)
  );
}

/** Average price of taking `qty` from ask levels [price, size], cheapest first. */
export function walk(levels: [number, number][], qty: number) {
  let rest = qty;
  let paid = 0;
  for (const [price, size] of [...levels].sort((a, b) => a[0] - b[0])) {
    const take = Math.min(size, rest);
    paid += take * price;
    rest -= take;
    if (rest <= 0) return paid / qty;
  }
  return undefined; // the book cannot fill the size
}

/**
 * Move quantities from source bins to target bins in proportion to overlap.
 * Edges are ascending; the target range must cover the source range.
 */
export function rebin(
  edges: number[],
  qty: number[],
  target: number[],
): number[] {
  const out = target.slice(1).map(() => 0);
  qty.forEach((q, i) => {
    const width = edges[i + 1] - edges[i];
    for (let j = 0; j < out.length; j++) {
      const overlap =
        Math.min(edges[i + 1], target[j + 1]) - Math.max(edges[i], target[j]);
      if (overlap > 0) out[j] += (q * overlap) / width;
    }
  });
  return out;
}

export const addBins = (rows: number[][]) =>
  rows[0].map((_, j) => sum(rows.map((r) => r[j])));
/** Histogram intersection of two profiles, each normalized to one. */
export const overlap = (a: number[], b: number[]) => {
  const q = shares(b);
  return sum(shares(a).map((p, j) => Math.min(p, q[j])));
};
/** One-dimensional Wasserstein distance in bins between normalized profiles. */
export function wasserstein(a: number[], b: number[]) {
  const q = shares(b);
  let carried = 0;
  let total = 0;
  shares(a).forEach((p, j) => {
    carried += p - q[j];
    total += Math.abs(carried);
  });
  return total;
}

/** Response gate of the absorption constructions. */
export const gate = (adverse: number, kappa: number) =>
  Math.exp(-Math.max(0, adverse) / kappa);

/** Sample covariance with n - 1. */
export const cov = (x: number[], y: number[]) => {
  const mx = avg(x);
  const my = avg(y);
  return sum(x.map((v, i) => (v - mx) * (y[i] - my))) / (x.length - 1);
};
export const corr = (x: number[], y: number[]) =>
  cov(x, y) / Math.sqrt(cov(x, x) * cov(y, y));
/** Correlation of x[t - lag] with y[t]. */
export const lagCorr = (x: number[], y: number[], lag: number) =>
  lag >= 0
    ? corr(x.slice(0, x.length - lag), y.slice(lag))
    : corr(x.slice(-lag), y.slice(0, y.length + lag));
export const partialCorr = (xy: number, xz: number, yz: number) =>
  (xy - xz * yz) / Math.sqrt((1 - xz * xz) * (1 - yz * yz));

/** Observations are [time, price], ascending in time. */
export type Ticks = [number, number][];
export function hayashiYoshida(x: Ticks, y: Ticks) {
  let total = 0;
  for (let i = 1; i < x.length; i++)
    for (let j = 1; j < y.length; j++)
      if (Math.max(x[i - 1][0], y[j - 1][0]) < Math.min(x[i][0], y[j][0]))
        total += (x[i][1] - x[i - 1][1]) * (y[j][1] - y[j - 1][1]);
  return total;
}
export function refreshTimes(x: Ticks, y: Ticks) {
  const out: number[] = [];
  let after = -Infinity;
  for (;;) {
    const a = x.find((r) => r[0] > after);
    const b = y.find((r) => r[0] > after);
    if (!a || !b) return out;
    after = Math.max(a[0], b[0]);
    out.push(after);
  }
}
export function refreshCov(x: Ticks, y: Ticks) {
  const at = (s: Ticks, t: number) => s.filter((r) => r[0] <= t).at(-1)![1];
  const t = refreshTimes(x, y);
  return sum(
    t
      .slice(1)
      .map((v, i) => (at(x, v) - at(x, t[i])) * (at(y, v) - at(y, t[i]))),
  );
}

/** Plug-in entropy in bits of the joint symbols formed by the columns. */
export function bits(...columns: number[][]) {
  const n = columns[0].length;
  const seen = new Map<string, number>();
  for (let i = 0; i < n; i++) {
    const key = columns.map((c) => c[i]).join(",");
    seen.set(key, (seen.get(key) ?? 0) + 1);
  }
  return -sum([...seen.values()].map((c) => (c / n) * Math.log2(c / n)));
}
export const mutualInfo = (x: number[], y: number[]) =>
  bits(x) + bits(y) - bits(x, y);
export const conditionalMI = (x: number[], y: number[], z: number[]) =>
  bits(x, z) + bits(y, z) - bits(x, y, z) - bits(z);
/** Order-one transfer entropy from x to y, in bits. */
export const transferEntropy = (x: number[], y: number[]) =>
  conditionalMI(y.slice(1), x.slice(0, -1), y.slice(0, -1));

/** Two-market common-factor weights from error-correction speeds. */
export function componentShare(a1: number, a2: number) {
  return [a2 / (a2 - a1), -a1 / (a2 - a1)];
}
/** Hasbrouck information share of market 1 under both orderings. */
export function informationShare(
  a1: number,
  a2: number,
  v1: number,
  v2: number,
  c: number,
) {
  const [g1, g2] = componentShare(a1, a2);
  const total = g1 * g1 * v1 + 2 * g1 * g2 * c + g2 * g2 * v2;
  const first = (g1 * Math.sqrt(v1) + (g2 * c) / Math.sqrt(v1)) ** 2 / total;
  const second = (g1 * g1 * (v1 - (c * c) / v2)) / total;
  return [first, second];
}

/** Directed weights W[from][to] of a network. */
export const outStrength = (w: number[][]) => w.map(sum);
export const inStrength = (w: number[][]) =>
  w.map((_, j) => sum(w.map((r) => r[j])));
export const netLeadership = (w: number[][]) => {
  const total = sum(outStrength(w));
  const incoming = inStrength(w);
  return outStrength(w).map((v, i) => (v - incoming[i]) / total);
};
export const density = (w: number[][], threshold: number) =>
  w.flatMap((r, i) => r.filter((v, j) => i !== j && v > threshold)).length /
  (w.length * (w.length - 1));
/** Newman modularity of a symmetric weight matrix for a given partition. */
export function modularity(w: number[][], group: number[]) {
  const degree = w.map(sum);
  const total = sum(degree);
  let q = 0;
  w.forEach((row, i) =>
    row.forEach((v, j) => {
      if (group[i] === group[j]) q += v - (degree[i] * degree[j]) / total;
    }),
  );
  return q / total;
}
export const jaccard = (a: string[], b: string[]) =>
  a.filter((e) => b.includes(e)).length / new Set([...a, ...b]).size;
/** Hysteresis: enter below lo or above hi, leave only past the inner bounds. */
export function regimes(
  values: number[],
  lo = 0.3,
  loExit = 0.4,
  hiExit = 0.6,
  hi = 0.7,
) {
  let state = "mixed";
  return values.map((v) => {
    if (state === "fragmented" && v <= loExit) return state;
    if (state === "integrated" && v >= hiExit) return state;
    state = v <= lo ? "fragmented" : v >= hi ? "integrated" : "mixed";
    return state;
  });
}
/** Mean signed move of the target after source events. */
export const response = (events: { sign: number; move: number }[]) =>
  avg(events.map((e) => e.sign * e.move));
