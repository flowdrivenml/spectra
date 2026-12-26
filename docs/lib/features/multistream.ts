// Shared illustrative multi-venue fixtures and causal alignment helpers for the
// multi-stream, multi-venue feature and multi-venue sampling pages.
//
// Everything here is invented data and website code. It is not an engine.
//
// Conventions:
// - times are milliseconds on one illustrative clock; prices are USDT per BTC;
//   quantities are BTC;
// - `eventTime` is what the venue stamped, `receiptTime` is when the recorder
//   got the message. A consumer can use a message only from `receiptTime`;
// - ties are ordered by (time, venue rank, sequence), mirroring the FinThesis
//   merge key (timestamp, stream rank, task rank, event ordinal);
// - a missing value is `undefined`, never zero.

export const venueIds = ["binance", "bybit", "okx"] as const;
export type VenueId = (typeof venueIds)[number];

export const venueNames: Record<VenueId, string> = {
  binance: "Binance",
  bybit: "Bybit",
  okx: "OKX",
};

type Common = {
  venue: VenueId;
  /** Per-venue sequence number. */
  seq: number;
  eventTime: number;
  receiptTime: number;
};
export type Quote = Common & {
  kind: "quote";
  bid: number;
  bidSize: number;
  ask: number;
  askSize: number;
};
export type Trade = Common & {
  kind: "trade";
  /** Aggressor: +1 buy, -1 sell. */
  side: 1 | -1;
  price: number;
  qty: number;
};
/** Continuity lost: state of this venue is unusable until the next quote. */
export type Gap = Common & { kind: "gap" };
export type StreamEvent = Quote | Trade | Gap;

export type TimeDomain = "exchange" | "receipt";
export const timeOf = (e: StreamEvent, domain: TimeDomain) =>
  domain === "exchange" ? e.eventTime : e.receiptTime;

/** Deterministic processing order. `rank` lists venues, first wins a tie. */
export function order<E extends StreamEvent>(
  events: readonly E[],
  domain: TimeDomain,
  rank: readonly VenueId[] = venueIds,
): E[] {
  return [...events].sort(
    (a, b) =>
      timeOf(a, domain) - timeOf(b, domain) ||
      rank.indexOf(a.venue) - rank.indexOf(b.venue) ||
      a.seq - b.seq,
  );
}

/** Ordered events grouped by equal time, for batch semantics. */
export function instants<E extends StreamEvent>(
  ordered: readonly E[],
  domain: TimeDomain,
): E[][] {
  const groups: E[][] = [];
  for (const e of ordered) {
    const last = groups.at(-1);
    if (last && timeOf(last[0], domain) === timeOf(e, domain)) last.push(e);
    else groups.push([e]);
  }
  return groups;
}

export type Held = { quote: Quote; age: number };

/**
 * Latest quote per venue after applying `ordered` events in turn. A gap drops
 * the venue's quote. `age` is measured from the chosen time domain.
 */
export function latestQuotes(
  ordered: readonly StreamEvent[],
  now: number,
  domain: TimeDomain,
): Partial<Record<VenueId, Held>> {
  const held: Partial<Record<VenueId, Held>> = {};
  for (const e of ordered) {
    if (e.kind === "gap") delete held[e.venue];
    else if (e.kind === "quote")
      held[e.venue] = { quote: e, age: now - timeOf(e, domain) };
  }
  return held;
}

/** Causal as-of: only events whose time in `domain` is at or before `now`. */
export const asOf = (
  events: readonly StreamEvent[],
  now: number,
  domain: TimeDomain = "receipt",
  rank: readonly VenueId[] = venueIds,
) =>
  latestQuotes(
    order(events, domain, rank).filter((e) => timeOf(e, domain) <= now),
    now,
    domain,
  );

/** Events an alignment used before a consumer could have received them. */
export const lookAhead = (
  events: readonly StreamEvent[],
  now: number,
  domain: TimeDomain,
) => events.filter((e) => timeOf(e, domain) <= now && e.receiptTime > now);

/**
 * Bounded out-of-order release. Arrivals are processed in receipt order; an
 * event is released once the watermark (largest event time seen minus
 * `lateness`) reaches it. Arrivals already behind the watermark are late.
 */
export function watermark<E extends StreamEvent>(
  events: readonly E[],
  lateness: number,
) {
  const released: { event: E; at: number }[] = [];
  const late: E[] = [];
  let buffer: E[] = [];
  let mark = -Infinity;
  for (const e of order(events, "receipt")) {
    if (e.eventTime < mark) {
      late.push(e);
      continue;
    }
    buffer.push(e);
    mark = Math.max(mark, e.eventTime - lateness);
    const ready = order(
      buffer.filter((x) => x.eventTime <= mark),
      "exchange",
    );
    buffer = buffer.filter((x) => x.eventTime > mark);
    for (const event of ready) released.push({ event, at: e.receiptTime });
  }
  return { released, late, pending: order(buffer, "exchange") };
}

export const mid = (q: Quote) => (q.bid + q.ask) / 2;
/** Difference of `price` from `reference` in basis points. */
export const bps = (price: number, reference: number) =>
  (price / reference - 1) * 1e4;

// ---------------------------------------------------------------- operators

const sum = (xs: readonly number[]) => xs.reduce((a, b) => a + b, 0);
export const mean = (xs: readonly number[]) =>
  xs.length ? sum(xs) / xs.length : undefined;

export function weightedMean(xs: readonly number[], w: readonly number[]) {
  const total = sum(w);
  return total > 0 ? sum(xs.map((x, i) => x * w[i])) / total : undefined;
}

/**
 * Weighted median: the smallest value whose cumulative weight reaches half the
 * total; when it reaches exactly half, the mean of it and the next value.
 */
export function weightedMedian(xs: readonly number[], w: readonly number[]) {
  const rows = xs
    .map((x, i) => [x, w[i]])
    .filter((r) => r[1] > 0)
    .sort((a, b) => a[0] - b[0]);
  const half = sum(rows.map((r) => r[1])) / 2;
  let seen = 0;
  for (let i = 0; i < rows.length; i++) {
    seen += rows[i][1];
    if (Math.abs(seen - half) < 1e-12 * half && rows[i + 1])
      return (rows[i][0] + rows[i + 1][0]) / 2;
    if (seen > half) return rows[i][0];
  }
}
export const median = (xs: readonly number[]) =>
  weightedMedian(
    xs,
    xs.map(() => 1),
  );

/**
 * Flow disagreement, 1 - |sum F| / sum |F|, in [0, 1]. Undefined when there is
 * no activity. A proposed Spectra construction.
 */
export function disagreement(flows: readonly number[]) {
  const total = sum(flows.map(Math.abs));
  return total > 0 ? 1 - Math.abs(sum(flows)) / total : undefined;
}

// ------------------------------------------------- eligibility and coverage

export type Contribution = {
  venue: VenueId;
  /** Undefined when the venue has no valid observation. */
  value?: number;
  age?: number;
};
export type Policy = {
  /** Unnormalized weights; a venue without one gets 1. */
  weights?: Partial<Record<VenueId, number>>;
  maxAge?: number;
  minVenues?: number;
  /** Venues whose absence invalidates the result. */
  required?: VenueId[];
  /** Minimum share of configured weight that must be present. */
  minCoverage?: number;
};
export type Excluded = { venue: VenueId; reason: "missing" | "stale" };

/** Decides who contributes, renormalizes their weights and reports coverage. */
export function eligible(
  inputs: readonly Contribution[],
  policy: Policy = {},
): {
  valid: boolean;
  used: { venue: VenueId; value: number; weight: number }[];
  excluded: Excluded[];
  coverage: number;
} {
  const excluded: Excluded[] = [];
  const kept: { venue: VenueId; value: number; raw: number }[] = [];
  const weightOf = (v: VenueId) => policy.weights?.[v] ?? 1;
  for (const { venue, value, age } of inputs) {
    if (value === undefined) excluded.push({ venue, reason: "missing" });
    else if (policy.maxAge !== undefined && !((age ?? 0) <= policy.maxAge))
      excluded.push({ venue, reason: "stale" });
    else kept.push({ venue, value, raw: weightOf(venue) });
  }
  const present = sum(kept.map((k) => k.raw));
  const configured = sum(inputs.map((i) => weightOf(i.venue)));
  const coverage = configured > 0 ? present / configured : 0;
  const valid =
    present > 0 &&
    kept.length >= (policy.minVenues ?? 1) &&
    coverage >= (policy.minCoverage ?? 0) &&
    (policy.required ?? []).every((v) => kept.some((k) => k.venue === v));
  return {
    valid,
    used: valid
      ? kept.map(({ venue, value, raw }) => ({
          venue,
          value,
          weight: raw / present,
        }))
      : [],
    excluded,
    coverage,
  };
}

// ----------------------------------------------------------------- fixtures

const quote = (
  venue: VenueId,
  seq: number,
  eventTime: number,
  delay: number,
  bid: number,
  ask: number,
  bidSize = 2,
  askSize = 2,
): Quote => ({
  kind: "quote",
  venue,
  seq,
  eventTime,
  receiptTime: eventTime + delay,
  bid,
  ask,
  bidSize,
  askSize,
});
const trade = (
  venue: VenueId,
  seq: number,
  eventTime: number,
  delay: number,
  side: 1 | -1,
  price: number,
  qty: number,
): Trade => ({
  kind: "trade",
  venue,
  seq,
  eventTime,
  receiptTime: eventTime + delay,
  side,
  price,
  qty,
});

/**
 * One invented second on three venues. By exchange time Binance moves first;
 * it is the slowest feed, so by receipt time Bybit appears to lead. Binance and
 * Bybit share the exchange timestamp 300; one OKX message is very late.
 */
export const timeline: StreamEvent[] = [
  quote("binance", 1, 0, 40, 99.9, 100.1),
  quote("bybit", 1, 0, 5, 99.9, 100.1),
  quote("okx", 1, 10, 25, 99.9, 100.1),
  trade("binance", 2, 100, 40, 1, 100.1, 3),
  quote("binance", 3, 101, 40, 100.1, 100.3),
  trade("bybit", 2, 120, 5, 1, 100.1, 1),
  quote("bybit", 3, 121, 5, 100.1, 100.3),
  quote("okx", 2, 200, 25, 100.0, 100.2),
  quote("binance", 4, 300, 40, 100.3, 100.5),
  quote("bybit", 4, 300, 5, 100.3, 100.5),
  quote("okx", 3, 320, 25, 100.2, 100.4),
  trade("bybit", 5, 500, 5, -1, 100.3, 2),
  quote("bybit", 6, 501, 5, 100.2, 100.4),
  trade("binance", 5, 520, 40, -1, 100.3, 1),
  quote("binance", 6, 521, 40, 100.2, 100.4),
  quote("okx", 4, 600, 200, 100.1, 100.3),
  trade("okx", 5, 620, 25, -1, 100.1, 2),
  quote("binance", 7, 900, 40, 100.2, 100.4),
  quote("bybit", 7, 905, 5, 100.2, 100.4),
];

/** Signed aggressive notional per venue over one aligned window, in USDT. */
export const flowExample: Record<VenueId, number> = {
  binance: 5_000_000,
  bybit: -4_000_000,
  okx: 1_000_000,
};

/**
 * The external-clock example: Binance and OKX drive 1,000 USDT dollar bars,
 * Bybit is observed. Rows are in availability order; `receiptTime` equals
 * `eventTime` so that only the order matters.
 */
export const externalClockExample: Trade[] = [
  trade("bybit", 1, 1, 0, 1, 100, 2),
  trade("binance", 1, 2, 0, 1, 100, 6), // 600 USDT
  trade("bybit", 2, 3, 0, 1, 101, 1),
  trade("okx", 1, 4, 0, -1, 100, 4), // 400 USDT
  trade("binance", 2, 5, 0, 1, 100, 10), // 1,000 USDT
  trade("bybit", 3, 6, 0, 1, 102, 1),
];
