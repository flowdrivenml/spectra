/** Level-one quote; `segment` increments when the book is rebuilt. */
export type Touch = {
  time: number;
  bid: number;
  bidSize: number;
  ask: number;
  askSize: number;
  segment: number;
};

/** Cont, Kukanov and Stoikov contribution of the change from p to q. */
export function ofi(p: Touch, q: Touch) {
  const bid =
    q.bid > p.bid
      ? q.bidSize
      : q.bid < p.bid
        ? -p.bidSize
        : q.bidSize - p.bidSize;
  const ask =
    q.ask < p.ask
      ? -q.askSize
      : q.ask > p.ask
        ? p.askSize
        : p.askSize - q.askSize;
  return bid + ask;
}

/** Without boundaries, the first quote after recovery is compared across the gap. */
export const contributions = (quotes: Touch[], respectBoundaries: boolean) =>
  quotes.map((q, i) => {
    const p = quotes[i - 1];
    if (!p || (respectBoundaries && p.segment !== q.segment)) return 0;
    return ofi(p, q);
  });

// Illustrative values, not recorded data.
export const gapExample: Touch[] = [
  { time: 1, bid: 100, bidSize: 4, ask: 101, askSize: 5, segment: 0 },
  { time: 2, bid: 100, bidSize: 6, ask: 101, askSize: 5, segment: 0 },
  { time: 3, bid: 100, bidSize: 6, ask: 101, askSize: 3, segment: 0 },
  { time: 9, bid: 103, bidSize: 9, ask: 104, askSize: 2, segment: 1 },
  { time: 10, bid: 103, bidSize: 7, ask: 104, askSize: 2, segment: 1 },
  { time: 11, bid: 103, bidSize: 7, ask: 104, askSize: 4, segment: 1 },
];
