// Shared spatial state primitives, defined on features/spatial/spatial-state.
import type { Level as BookLevel, MarketEvent } from "../../sampling/types";
import type { Level, Profile } from "../types";

export type Side = "bid" | "ask";

/** Displayed size at a price, or null when the book does not cover the price. */
export function displayedAt(
  levels: BookLevel[],
  price: number,
  side: Side,
): number | null {
  const found = levels.find(([p]) => p === price);
  if (found) return found[1];
  const outside =
    levels.length === 0 ||
    (side === "bid"
      ? price < Math.min(...levels.map(([p]) => p))
      : price > Math.max(...levels.map(([p]) => p)));
  return outside ? null : 0;
}

export function best(levels: BookLevel[], side: Side): number | null {
  const prices = levels.filter(([, q]) => q > 0).map(([p]) => p);
  if (!prices.length) return null;
  return side === "bid" ? Math.max(...prices) : Math.min(...prices);
}

export function midOf(bids: BookLevel[], asks: BookLevel[]): number | null {
  const b = best(bids, "bid");
  const a = best(asks, "ask");
  return b === null || a === null || a <= b ? null : (a + b) / 2;
}

/** One level between two books of one venue: N = dD + E = A - C. */
export type Track = {
  d: number | null;
  t: number;
  /** Executed against this level since the previous book. */
  e: number;
};
export const emptyTrack: Track = { d: null, t: 0, e: 0 };

export type Transition = {
  previous: number;
  current: number;
  executed: number;
  change: number;
  net: number;
  dt: number;
};

/** Advance one tracked bid level. transition is null without a predecessor. */
export function track(
  state: Track,
  event: MarketEvent,
  price: number,
): { state: Track; transition: Transition | null } {
  if (event.kind === "gap") return { state: emptyTrack, transition: null };
  if (event.kind === "trade") {
    const hit =
      event.side === -1 && event.price === price && state.d !== null
        ? event.qty
        : 0;
    return { state: { ...state, e: state.e + hit }, transition: null };
  }
  if (event.kind !== "book") return { state, transition: null };
  const d = displayedAt(event.bids, price, "bid");
  const next = { d, t: event.t, e: 0 };
  if (d === null || state.d === null) return { state: next, transition: null };
  const change = d - state.d;
  return {
    state: next,
    transition: {
      previous: state.d,
      current: d,
      executed: state.e,
      change,
      net: change + state.e,
      dt: event.t - state.t,
    },
  };
}

export const quantity = (level: Level, side: Side) =>
  (side === "bid" ? level.bid : level.ask) ?? 0;

export function profileBest(profile: Profile, side: Side): number | null {
  const prices = profile.levels
    .filter((l) => quantity(l, side) > 0)
    .map((l) => l.price);
  if (!prices.length) return null;
  return side === "bid" ? Math.max(...prices) : Math.min(...prices);
}

export function profileMid(profile: Profile): number | null {
  const b = profileBest(profile, "bid");
  const a = profileBest(profile, "ask");
  return b === null || a === null ? null : (a + b) / 2;
}

/** Sizes on the N consecutive ticks starting at the best quote, empty = 0. */
export function band(profile: Profile, side: Side, ticks: number) {
  const top = profileBest(profile, side);
  if (top === null) return [];
  const step = side === "bid" ? -1 : 1;
  return Array.from({ length: ticks }, (_, k) => {
    const price = top + step * k;
    const level = profile.levels.find((l) => l.price === price);
    return { price, q: level ? quantity(level, side) : 0 };
  });
}

/** Left-closed bucket index of a price relative to a reference. */
export const bucketOf = (price: number, reference: number, width: number) =>
  Math.floor((price - reference) / width);
