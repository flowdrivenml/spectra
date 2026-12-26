// Reusable footprint-profile helpers for the website demonstrations.
// Convention (basic footprint formulation): ask-side volume is buyer-initiated
// (`buy`, B), bid-side volume is seller-initiated (`sell`, S), delta = B - S.
import type { Level, Profile } from "./types";

export type Row = {
  price: number;
  buy: number;
  sell: number;
  volume: number;
  delta: number;
};

/**
 * Contiguous ladder, lowest price first, from the lowest to the highest traded
 * level. Demonstrations use a bucket width of one tick: missing interior prices
 * become empty rows and repeated prices are merged.
 */
export function ladder(levels: Level[]): Row[] {
  const byPrice = new Map<number, { buy: number; sell: number }>();
  for (const l of levels) {
    const at = byPrice.get(l.price) ?? { buy: 0, sell: 0 };
    byPrice.set(l.price, { buy: at.buy + l.buy, sell: at.sell + l.sell });
  }
  const traded = [...byPrice.entries()]
    .filter(([, v]) => v.buy + v.sell > 0)
    .map(([price]) => price);
  if (traded.length === 0) return [];
  const low = Math.min(...traded);
  const high = Math.max(...traded);
  return Array.from({ length: high - low + 1 }, (_, i) => {
    const price = low + i;
    const { buy, sell } = byPrice.get(price) ?? { buy: 0, sell: 0 };
    return { price, buy, sell, volume: buy + sell, delta: buy - sell };
  });
}

export const sum = (xs: number[]) => xs.reduce((a, x) => a + x, 0);

/** null when the denominator is zero. */
export const ratio = (a: number, b: number) => (b === 0 ? null : a / b);

export const mean = (xs: number[]) => ratio(sum(xs), xs.length);

/** Even counts average the two middle values. */
export function median(xs: number[]): number | null {
  if (xs.length === 0) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/** Population central moment: the divisor is the number of values. */
export function centralMoment(xs: number[], order: number): number | null {
  const m = mean(xs);
  return m === null ? null : mean(xs.map((x) => (x - m) ** order));
}

/** Moment ratio m_order / m_2^(order/2); null for a constant profile. */
export function standardizedMoment(xs: number[], order: number): number | null {
  const m2 = centralMoment(xs, 2);
  const mk = centralMoment(xs, order);
  return m2 === null || mk === null || m2 === 0 ? null : mk / m2 ** (order / 2);
}

/** Sum of the k largest values. */
export const topSum = (xs: number[], k: number) =>
  sum([...xs].sort((a, b) => b - a).slice(0, k));

/** Weighted mean price; null when the weights sum to zero. */
export function centerOfMass(rows: Row[], weight: (r: Row) => number) {
  if (rows.length === 0) return null;
  const base = rows[0].price;
  const offset = ratio(
    sum(rows.map((r) => (r.price - base) * weight(r))),
    sum(rows.map(weight)),
  );
  return offset === null ? null : base + offset;
}

/**
 * Highest-volume row. Ties go to the row nearest the close, then to the lower
 * price. Returns the zero-based ladder position, or -1 for an empty ladder.
 */
export function pointOfControl(rows: Row[], close: number): number {
  let best = -1;
  rows.forEach((r, i) => {
    if (
      best < 0 ||
      r.volume > rows[best].volume ||
      (r.volume === rows[best].volume &&
        Math.abs(r.price - close) < Math.abs(rows[best].price - close))
    )
      best = i;
  });
  return best;
}

/** Zero-based ladder position of a price, or null outside the ladder. */
export function position(rows: Row[], price: number): number | null {
  const i = rows.findIndex((r) => r.price === price);
  return i < 0 ? null : i;
}

/** Map a per-row quantity back onto the order of the profile's own levels. */
export function perLevel(
  profile: Profile,
  rows: Row[],
  f: (r: Row, i: number) => number | null,
): (number | null)[] {
  return profile.levels.map((l) => {
    const i = position(rows, l.price);
    return i === null ? null : f(rows[i], i);
  });
}
