// Decayed per-price execution memory shared by the support and resistance
// demonstrations. Website demonstration code, not the proposed Rust engine.
//
// - Prices are integers in one declared price unit (ticks).
// - `at` is any non-decreasing memory coordinate: milliseconds, trade count,
//   traded volume, bar number. `halfLife` is in the same unit.
// - `halfLife: null` means no decay (cumulative since the start).
// - Values are decayed event MASS (quantity), not averages.
// - All functions return new values and never mutate their argument, so the
//   state is plain JSON that can be used directly inside a StreamDemo.

/** Buy-, sell-initiated and unknown-side mass, valid as of `at`. */
export type Cell = { b: number; s: number; u: number; at: number };

export type SpatialMemory = {
  halfLife: number | null;
  /** Latest coordinate seen; every read defaults to it. */
  now: number;
  /** Coordinate of the latest feed gap: older mass is a lower bound. */
  gapAt: number | null;
  cells: Record<number, Cell>;
};

export type Trade = {
  at: number;
  price: number;
  qty: number;
  /** Aggressor: 1 buy, -1 sell, 0 unknown. */
  side: 1 | -1 | 0;
};

export type Row = { price: number; b: number; s: number; u: number };

export function createMemory(halfLife: number | null): SpatialMemory {
  if (halfLife !== null && !(halfLife > 0))
    throw new RangeError("half-life must be positive or null");
  return { halfLife, now: -Infinity, gapAt: null, cells: {} };
}

/** 2^(-elapsed / halfLife); elapsed must not be negative. */
export function decayFactor(elapsed: number, halfLife: number | null): number {
  if (!(elapsed >= 0)) throw new RangeError("memory cannot run backwards");
  return halfLife === null || elapsed === 0 ? 1 : 2 ** (-elapsed / halfLife);
}

/** Move the clock without touching any cell (decay stays lazy). */
export function advance(memory: SpatialMemory, at: number): SpatialMemory {
  if (!(at >= memory.now)) throw new RangeError("memory cannot run backwards");
  return { ...memory, now: at };
}

/**
 * Add one execution. Both sides of the touched cell share one timestamp, so
 * both are decayed to `trade.at` before the quantity is added. Other cells are
 * not touched. Equal coordinates give factor 1, so every print accumulates.
 */
export function addTrade(memory: SpatialMemory, trade: Trade): SpatialMemory {
  const { at, price, qty, side } = trade;
  if (!Number.isInteger(price))
    throw new RangeError("price must be an integer number of ticks");
  if (!(qty > 0)) throw new RangeError("quantity must be positive");
  const next = advance(memory, at);
  const old = memory.cells[price];
  const f = old ? decayFactor(at - old.at, memory.halfLife) : 0;
  const cell: Cell = {
    b: (old?.b ?? 0) * f + (side === 1 ? qty : 0),
    s: (old?.s ?? 0) * f + (side === -1 ? qty : 0),
    u: (old?.u ?? 0) * f + (side === 0 ? qty : 0),
    at,
  };
  return { ...next, cells: { ...memory.cells, [price]: cell } };
}

/** Record a feed gap. Mass is kept; consumers must treat it as incomplete. */
export function markGap(memory: SpatialMemory, at: number): SpatialMemory {
  return { ...advance(memory, at), gapAt: at };
}

/** Decayed mass at one price; zeros if nothing was ever recorded there. */
export function read(
  memory: SpatialMemory,
  price: number,
  at: number = memory.now,
): Row {
  const c = memory.cells[price];
  if (!c) return { price, b: 0, s: 0, u: 0 };
  const f = decayFactor(at - c.at, memory.halfLife);
  return { price, b: c.b * f, s: c.s * f, u: c.u * f };
}

/** Every retained price, ascending, decayed to `at`. O(P log P). */
export function rows(memory: SpatialMemory, at: number = memory.now): Row[] {
  return Object.keys(memory.cells)
    .map(Number)
    .sort((x, y) => x - y)
    .map((price) => read(memory, price, at));
}

/** Left-closed bucket index; rounds toward negative infinity. */
export const bucket = (price: number, origin: number, width: number): number =>
  Math.floor((price - origin) / width);

/**
 * Drop cells whose total decayed mass is below `epsilon` (mass units).
 * `dropped` is the discarded mass at `at`: the largest error any sum over
 * cells can have from this call, and it only shrinks under further decay.
 */
export function prune(
  memory: SpatialMemory,
  epsilon: number,
  at: number = memory.now,
): { memory: SpatialMemory; dropped: number } {
  let dropped = 0;
  const cells: Record<number, Cell> = {};
  for (const row of rows(memory, at)) {
    const mass = row.b + row.s + row.u;
    if (mass < epsilon) dropped += mass;
    else cells[row.price] = memory.cells[row.price];
  }
  return { memory: { ...memory, cells }, dropped };
}
