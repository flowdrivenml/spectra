import { random } from "@/data/synthetic";
import { ofi, type Quote } from "@/lib/flow";

export type Event =
  | {
      kind: "depth";
      t: number;
      side: "bid" | "ask";
      price: number;
      size: number;
    }
  | { kind: "trade"; t: number; side: 1 | -1; price: number; size: number };

export type State = {
  bids: Map<number, number>;
  asks: Map<number, number>;
  trades: Extract<Event, { kind: "trade" }>[];
  ofi: number;
  quote?: Quote;
};

const depth = (t: number, side: "bid" | "ask", price: number, size: number) =>
  ({ kind: "depth", t, side, price, size }) as const;

/** An invented but internally consistent event stream: the book never crosses. */
export function session(length: number, seed = 3): Event[] {
  const next = random(seed);
  const bids = new Map<number, number>();
  const asks = new Map<number, number>();
  const events: Event[] = [];
  let t = 0;
  const emit = (event: Event) => {
    events.push(event);
    if (event.kind === "depth") {
      const side = event.side === "bid" ? bids : asks;
      if (event.size) side.set(event.price, event.size);
      else side.delete(event.price);
    }
  };
  for (let i = 0; i < 6; i++) {
    emit(depth(0, "bid", 999 - i, 4 + Math.floor(next() * 14)));
    emit(depth(0, "ask", 1000 + i, 4 + Math.floor(next() * 14)));
  }
  while (events.length < length) {
    t += 20 + Math.floor(next() * 180);
    const bid = Math.max(...bids.keys());
    const ask = Math.min(...asks.keys());
    const roll = next();
    if (roll < 0.3) {
      const side = next() < 0.53 ? 1 : -1;
      const price = side > 0 ? ask : bid;
      const book = side > 0 ? asks : bids;
      const size = Math.min(book.get(price)!, 1 + Math.floor(next() * 8));
      emit({ kind: "trade", t, side, price, size });
      const left = book.get(price)! - size;
      const name = side > 0 ? "ask" : "bid";
      emit(depth(t, name, price, left));
      // Keep the ladder populated behind a consumed level.
      if (!left) {
        const far =
          side > 0
            ? Math.max(price, ...book.keys()) + 1
            : Math.min(price, ...book.keys()) - 1;
        emit(depth(t, name, far, 4 + Math.floor(next() * 14)));
      }
    } else {
      const side = next() < 0.5 ? "bid" : "ask";
      let offset = Math.floor(next() * 4);
      // Occasionally improve the best price when the spread allows it.
      if (ask - bid > 1 && next() < 0.7) offset = -1;
      const price = side === "bid" ? bid - offset : ask + offset;
      emit(depth(t, side, price, 1 + Math.floor(next() * 18)));
    }
  }
  return events;
}

/** A pure function of the event prefix, so seeking is deterministic. */
export function replay(events: Event[], upto: number): State {
  const state: State = {
    bids: new Map(),
    asks: new Map(),
    trades: [],
    ofi: 0,
  };
  for (const event of events.slice(0, upto)) {
    if (event.kind === "trade") {
      state.trades.push(event);
      continue;
    }
    const side = event.side === "bid" ? state.bids : state.asks;
    if (event.size) side.set(event.price, event.size);
    else side.delete(event.price);
    if (!state.bids.size || !state.asks.size) continue;
    const bid = Math.max(...state.bids.keys());
    const ask = Math.min(...state.asks.keys());
    const quote = {
      bid,
      ask,
      bidSize: state.bids.get(bid)!,
      askSize: state.asks.get(ask)!,
    };
    // Skip the initial snapshot: it is state, not order flow.
    if (state.quote && event.t > 0) state.ofi += ofi(state.quote, quote);
    state.quote = quote;
  }
  return state;
}
