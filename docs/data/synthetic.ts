// Deterministic, invented market data for demonstrations. Not a recording.

export type Trade = {
  t: number; // milliseconds from the start
  price: number; // integer ticks
  qty: number;
  side: 1 | -1;
};

/** Small linear congruential generator, so every visit sees the same data. */
export function random(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
}

export function tape(length: number, seed = 7): Trade[] {
  const next = random(seed);
  const trades: Trade[] = [];
  let t = 0;
  let price = 1000;
  for (let i = 0; i < length; i++) {
    // Alternate quiet, busy and one-sided regimes.
    const regime = Math.floor(i / 60) % 4;
    const busy = regime === 1 || regime === 3;
    const bias = regime === 1 ? 0.74 : regime === 3 ? 0.28 : 0.5;
    t += 1 + Math.floor(-Math.log(1 - next()) * (busy ? 90 : 620));
    const side = next() < bias ? 1 : -1;
    if (next() < 0.45) price += side;
    const qty = 1 + Math.floor(next() * next() * (busy ? 24 : 9));
    trades.push({ t, price, qty, side });
  }
  return trades;
}
