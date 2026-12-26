// Replay reads the same events as the sampling laboratory; boundaries come from
// the same operators. Only order flow and depth history are derived here.
import { ofi } from "@/lib/flow";
import type { MarketEvent } from "@/lib/sampling/types";

export type BookEvent = Extract<MarketEvent, { kind: "book" }>;

export const touch = (book: BookEvent) => ({
  bid: book.bids[0][0],
  bidSize: book.bids[0][1],
  ask: book.asks[0][0],
  askSize: book.asks[0][1],
});

/** Cumulative venue-A OFI after each event. A gap leaves no predecessor. */
export function cumulativeOfi(events: MarketEvent[]) {
  let previous: ReturnType<typeof touch> | undefined;
  let total = 0;
  return events.map((e) => {
    if (e.kind === "gap" && e.venue !== "B") previous = undefined;
    if (
      e.kind === "book" &&
      e.venue !== "B" &&
      e.bids.length &&
      e.asks.length
    ) {
      const next = touch(e);
      if (previous) total += ofi(previous, next);
      previous = next;
    }
    return total;
  });
}
