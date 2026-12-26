// What the alignment timeline reports, computed from the shared fixture so that
// the pages, the component and the unit tests cannot disagree.
import {
  bps,
  instants,
  latestQuotes,
  lookAhead,
  mean,
  mid,
  order,
  timeline,
  timeOf,
  venueIds,
  type StreamEvent,
  type TimeDomain,
  type VenueId,
} from "./multistream";

export type TimelineSettings = {
  domain: TimeDomain;
  now: number;
  /** Added to every Binance receipt time. */
  extraDelay: number;
  ties: "rank" | "batch";
  first: VenueId;
};

export function alignTimeline(s: TimelineSettings) {
  const events: StreamEvent[] = timeline.map((e) =>
    e.venue === "binance"
      ? { ...e, receiptTime: e.receiptTime + s.extraDelay }
      : e,
  );
  const rank = [s.first, ...venueIds.filter((v) => v !== s.first)];
  const ordered = order(events, s.domain, rank).filter(
    (e) => timeOf(e, s.domain) <= s.now,
  );
  const held = latestQuotes(ordered, s.now, s.domain);
  const mids = venueIds.flatMap((v) => (held[v] ? [mid(held[v].quote)] : []));

  // Divergence of Binance from Bybit as seen after each processing step.
  const steps =
    s.ties === "batch" ? instants(ordered, s.domain) : ordered.map((e) => [e]);
  const seen: StreamEvent[] = [];
  let largest = 0;
  for (const step of steps) {
    seen.push(...step);
    if (timeOf(step[0], s.domain) < 300) continue;
    const q = latestQuotes(seen, s.now, s.domain);
    if (q.binance && q.bybit)
      largest = Math.max(
        largest,
        Math.abs(bps(mid(q.binance.quote), mid(q.bybit.quote))),
      );
  }

  return {
    events,
    held,
    consensus: mean(mids),
    dispersion: mids.length
      ? bps(Math.max(...mids), Math.min(...mids))
      : undefined,
    early: lookAhead(events, s.now, s.domain),
    /** First venue whose mid reaches 100.4, in processing order. */
    leader: ordered.find((e) => e.kind === "quote" && mid(e) > 100.35)?.venue,
    divergence: largest,
  };
}
