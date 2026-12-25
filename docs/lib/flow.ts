export type Quote = {
  bid: number;
  bidSize: number;
  ask: number;
  askSize: number;
};

/** Cont, Kukanov and Stoikov contribution of one best-quote change. */
export function ofi(previous: Quote, next: Quote) {
  let value = 0;
  if (next.bid >= previous.bid) value += next.bidSize;
  if (next.bid <= previous.bid) value -= previous.bidSize;
  if (next.ask <= previous.ask) value -= next.askSize;
  if (next.ask >= previous.ask) value += previous.askSize;
  return value;
}

export type Bucket = { buy: number; sell: number };

/** Split signed trades into buckets of equal volume. Partial tail excluded. */
export function volumeBuckets(
  trades: { qty: number; side: 1 | -1 }[],
  size: number,
) {
  const full: Bucket[] = [];
  let open: Bucket = { buy: 0, sell: 0 };
  for (const trade of trades) {
    let remaining = trade.qty;
    while (remaining > 0) {
      const take = Math.min(remaining, size - open.buy - open.sell);
      if (trade.side > 0) open.buy += take;
      else open.sell += take;
      remaining -= take;
      if (open.buy + open.sell >= size) {
        full.push(open);
        open = { buy: 0, sell: 0 };
      }
    }
  }
  return { full, open };
}
