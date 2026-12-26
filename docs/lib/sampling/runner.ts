import type { Bar, Market, MarketEvent, Operator, Params, Step } from "./types";

type Open = Omit<
  Bar,
  | "id"
  | "segment"
  | "triggerSeq"
  | "availableTime"
  | "statistic"
  | "threshold"
  | "overshoot"
  | "reason"
>;

export type Snapshot = {
  state: unknown;
  market: Market;
  open: Open | null;
  bars: number;
  segment: number;
  discarded: number;
  last: { value: number | null; threshold: number | null };
};

function add(open: Open | null, event: MarketEvent, seq: number): Open {
  const bar = open ?? {
    firstSeq: seq,
    lastSeq: seq,
    openTime: event.t,
    closeTime: event.t,
    open: null,
    high: null,
    low: null,
    close: null,
    trades: 0,
    events: 0,
    volume: 0,
    buyVolume: 0,
    sellVolume: 0,
    notional: 0,
  };
  bar.lastSeq = seq;
  bar.closeTime = event.t;
  bar.events += 1;
  // With two venues, venue A provides the bar's prices and activity.
  if (event.kind === "trade" && event.venue !== "B") {
    bar.open ??= event.price;
    bar.high = Math.max(bar.high ?? event.price, event.price);
    bar.low = Math.min(bar.low ?? event.price, event.price);
    bar.close = event.price;
    bar.trades += 1;
    bar.volume += event.qty;
    bar.notional += event.price * event.qty;
    if (event.side === 1) bar.buyVolume += event.qty;
    if (event.side === -1) bar.sellVolume += event.qty;
  }
  return bar;
}

/** Incremental execution of one operator. Batch and replay both use this. */
export function createRunner(
  operator: Operator,
  params: Params,
  from?: Snapshot,
) {
  for (const spec of operator.params) {
    const value = params[spec.key];
    if (
      !Number.isFinite(value) ||
      value < spec.min ||
      value > spec.max ||
      (spec.type === "integer" && !Number.isInteger(value))
    )
      throw Error(`${operator.id}: invalid ${spec.key} = ${value}`);
  }
  const s: Snapshot = from
    ? structuredClone(from)
    : {
        state: operator.init(params),
        market: { books: {}, seq: -1 },
        open: null,
        bars: 0,
        segment: 0,
        discarded: 0,
        last: { value: null, threshold: null },
      };

  function close(
    triggerSeq: number,
    availableTime: number,
    reason: string,
  ): Bar {
    const { value, threshold } = s.last;
    const bar: Bar = {
      ...s.open!,
      id: s.bars++,
      segment: s.segment,
      triggerSeq,
      availableTime,
      statistic: value,
      threshold,
      overshoot:
        value === null || threshold === null
          ? null
          : Math.abs(value) - threshold,
      reason,
    };
    s.open = null;
    operator.reset(s.state, params);
    return bar;
  }

  return {
    push(event: MarketEvent): Step {
      const seq = ++s.market.seq;
      if (event.kind === "gap") {
        if (s.open) s.discarded += 1;
        s.open = null;
        s.segment += 1;
        delete s.market.books[event.venue ?? "A"];
        operator.invalidate(s.state, params);
        s.last = { value: null, threshold: null };
        return { seq, value: null, threshold: null };
      }
      if (event.kind === "book")
        s.market.books[event.venue ?? "A"] = {
          t: event.t,
          bids: event.bids,
          asks: event.asks,
        };
      let closed: Bar | undefined;
      const early = operator.before?.(s.state, event, params, s.market);
      if (early && s.open) closed = close(seq, event.t, early);
      const decision = operator.step(s.state, event, params, s.market);
      if (decision.include !== false && event.kind !== "timer")
        s.open = add(s.open, event, seq);
      s.last = { value: decision.value, threshold: decision.threshold };
      if (decision.close && s.open)
        closed = close(seq, event.t, decision.close);
      return { ...decision, seq, closed };
    },
    snapshot: (): Snapshot => structuredClone(s),
    /** The unfinished bar. It is never emitted as a completed one. */
    open: () => s.open,
    discarded: () => s.discarded,
  };
}

export function run(operator: Operator, events: MarketEvent[], params: Params) {
  const runner = createRunner(operator, params);
  const steps = events.map((event) => runner.push(event));
  return {
    steps,
    bars: steps.flatMap((step) => (step.closed ? [step.closed] : [])),
    open: runner.open(),
    discarded: runner.discarded(),
  };
}

export const defaults = (operator: Operator): Params =>
  Object.fromEntries(operator.params.map((p) => [p.key, p.default]));
