// Pure arithmetic behind the volatility demonstrations. Returns are in basis
// points (bp) unless a demonstration says otherwise; variances are in bp².

export const sum = (x: number[]) => x.reduce((a, b) => a + b, 0);
export const mean = (x: number[]) => sum(x) / x.length;
export const ratio = (a: number, b: number) => (b > 0 ? a / b : null);
/** Natural log of x + eps; undefined when the argument is not positive. */
export const safeLog = (x: number, eps = 0) =>
  x + eps > 0 ? Math.log(x + eps) : null;

export const realizedVariance = (r: number[]) => sum(r.map((v) => v * v));
export const downside = (r: number[]) =>
  realizedVariance(r.filter((v) => v < 0));
export const upside = (r: number[]) => realizedVariance(r.filter((v) => v > 0));

/** (π/2) Σ|r_i||r_{i-1}| inside one bar; optionally scaled by M/(M−1). */
export function bipower(r: number[], correct = 0): number | null {
  if (r.length < 2) return null;
  let s = 0;
  for (let i = 1; i < r.length; i++) s += Math.abs(r[i] * r[i - 1]);
  const scale = correct ? r.length / (r.length - 1) : 1;
  return (Math.PI / 2) * s * scale;
}

export function jumpParts(r: number[], c = 1, correct = 0) {
  const rv = realizedVariance(r);
  const bv = bipower(r, correct);
  if (bv === null) return { rv, bv, j: null, cont: null };
  const j = Math.max(rv - c * bv, 0);
  return { rv, bv, j, cont: rv - j };
}

/**
 * Rank of the last value among the last w values.
 * ties 0: share ≤ current, current included (basic form).
 * ties 1: mid-rank, equal values count one half.
 * ties 2: share of the w previous values that are strictly smaller.
 */
export function rank(x: number[], w: number, ties = 0): number | null {
  const need = ties === 2 ? w + 1 : w;
  if (x.length < need) return null;
  const v = x[x.length - 1];
  const window = ties === 2 ? x.slice(-w - 1, -1) : x.slice(-w);
  const less = window.filter((u) => u < v).length;
  const equal = window.filter((u) => u === v).length;
  if (ties === 1) return (less + equal / 2) / w;
  if (ties === 2) return less / w;
  return (less + equal) / w;
}

export const rankSeries = (x: number[], w: number, ties = 0) =>
  x.map((_, i) => rank(x.slice(0, i + 1), w, ties));

export const stateSeries = (
  x: number[],
  w: number,
  lo: number,
  hi: number,
  ties = 0,
) =>
  rankSeries(x, w, ties).map((q) =>
    q === null ? null : q < lo ? 0 : q > hi ? 2 : 1,
  );

/** Consecutive observations, including this one, spent in the current state. */
export function durations(s: (number | null)[]) {
  let d = 0;
  return s.map((v, i) => {
    if (v === null) return ((d = 0), null);
    d = i > 0 && s[i - 1] === v ? d + 1 : 1;
    return d;
  });
}

export function populationStd(x: number[]) {
  const m = mean(x);
  return Math.sqrt(mean(x.map((v) => (v - m) ** 2)));
}

export type Ohlc = [number, number, number, number];
export function bars(flat: number[]): Ohlc[] | null {
  if (flat.length === 0 || flat.length % 4) return null;
  const out: Ohlc[] = [];
  for (let i = 0; i < flat.length; i += 4) {
    const [o, h, l, c] = flat.slice(i, i + 4);
    if (!(l > 0 && h >= Math.max(o, c) && l <= Math.min(o, c))) return null;
    out.push([o, h, l, c]);
  }
  return out;
}
const bp = (a: number, b: number) => Math.log(a / b) * 1e4;
export const parkinson = ([, h, l]: Ohlc) => bp(h, l) ** 2 / (4 * Math.LN2);
export const garmanKlass = ([o, h, l, c]: Ohlc) =>
  0.5 * bp(h, l) ** 2 - (2 * Math.LN2 - 1) * bp(c, o) ** 2;
export const rogersSatchell = ([o, h, l, c]: Ohlc) =>
  bp(h, c) * bp(h, o) + bp(l, c) * bp(l, o);

/** The first bar only supplies the previous close. */
export function yangZhang(all: Ohlc[]) {
  const n = all.length - 1;
  if (n < 2) return null;
  const used = all.slice(1);
  const night = used.map((b, i) => bp(b[0], all[i][3]));
  const day = used.map((b) => bp(b[3], b[0]));
  const sample = (x: number[]) => (populationStd(x) ** 2 * n) / (n - 1);
  const vo = sample(night);
  const vc = sample(day);
  const vrs = mean(used.map(rogersSatchell));
  const k = 0.34 / (1.34 + (n + 1) / (n - 1));
  return { value: vo + k * vc + (1 - k) * vrs, vo, vc, vrs, k };
}
