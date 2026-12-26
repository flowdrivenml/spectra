import type { MarketEvent, Operator, ParamSpec } from "../types";

// Standard bars are built from trades only. Books, timers and venue B return
// `include: false`, so they never open a bar and are never counted in one.

type Trade = Extract<MarketEvent, { kind: "trade" }>;

const isTrade = (event: MarketEvent): event is Trade =>
  event.kind === "trade" && event.venue !== "B";

const trade = (t: number, price: number, qty: number): Trade => ({
  kind: "trade",
  t,
  price,
  qty,
  side: 1,
});

type TimeState = {
  /** Interval index of the open bar; null while no bar is open. */
  slot: number | null;
  elapsed: number | null;
};

// Intervals are (origin + (k - 1)h, origin + kh]: an event exactly on a
// boundary belongs to the interval that ends there.
const slotOf = (t: number, h: number, origin: number) =>
  Math.ceil((t - origin) / h);

const time: Operator<TimeState> = {
  id: "time",
  name: "Time bars",
  category: "Standard",
  summary: "Fixed chronological intervals; empty intervals emit no bar.",
  inputs: ["trades", "timer"],
  provenance: "Established methodology",
  docs: "/features/sampling/time-bars/",
  statistic: "time elapsed in the interval (ms)",
  params: [
    {
      key: "interval",
      symbol: "h",
      label: "Interval length",
      type: "integer",
      min: 1,
      max: 86_400_000,
      step: 100,
      default: 5000,
      unit: "ms of event time",
      meaning: "Length of each interval",
      raising: "Fewer, longer bars that become available later",
    },
    {
      key: "origin",
      symbol: "o",
      label: "Interval origin",
      type: "integer",
      min: 0,
      max: 86_400_000,
      step: 100,
      default: 0,
      unit: "ms on the event time axis",
      meaning: "Boundaries are at origin plus whole intervals",
      raising: "Shifts every boundary later (only its value modulo h matters)",
      optional: true,
    },
  ],
  init: () => ({ slot: null, elapsed: null }),
  before(state, event, p) {
    return state.slot !== null &&
      slotOf(event.t, p.interval, p.origin) > state.slot
      ? "interval ended"
      : null;
  },
  step(state, event, p) {
    if (!isTrade(event))
      return { value: state.elapsed, threshold: null, include: false };
    state.slot = slotOf(event.t, p.interval, p.origin);
    const end = p.origin + state.slot * p.interval;
    state.elapsed = event.t - (end - p.interval);
    return {
      value: state.elapsed,
      // A time bar has no overshoot: the boundary is nominal, not reached.
      threshold: null,
      detail: { interval: state.slot, "nominal close": end },
    };
  },
  reset(state) {
    state.slot = null;
    state.elapsed = null;
  },
  invalidate(state) {
    state.slot = null;
    state.elapsed = null;
  },
  example: {
    events: [
      trade(100, 100, 2),
      trade(600, 101, 1),
      trade(1000, 102, 3),
      trade(1000, 101, 1),
      trade(1400, 102, 1),
      { kind: "timer", t: 2000 },
      { kind: "timer", t: 3000 },
      { kind: "timer", t: 4000 },
      trade(4200, 103, 2),
      { kind: "timer", t: 5000 },
      trade(5100, 104, 1),
    ],
    params: { interval: 1000, origin: 0 },
    closes: [4, 6, 10],
  },
};

/** Fixed-threshold accumulation. The crossing trade stays whole. */
function activity(spec: {
  id: string;
  name: string;
  summary: string;
  docs: string;
  statistic: string;
  contribution: string;
  reason: string;
  param: ParamSpec;
  weight: (trade: Trade) => number;
  example: Operator["example"];
}): Operator<{ total: number }> {
  const { key } = spec.param;
  return {
    id: spec.id,
    name: spec.name,
    category: "Standard",
    summary: spec.summary,
    inputs: ["trades"],
    provenance: "Established methodology",
    docs: spec.docs,
    statistic: spec.statistic,
    params: [spec.param],
    init: () => ({ total: 0 }),
    step(state, event, p) {
      const threshold = p[key];
      if (!isTrade(event))
        return { value: state.total, threshold, include: false };
      const previous = state.total;
      const added = spec.weight(event);
      state.total += added;
      return {
        value: state.total,
        threshold,
        close: state.total >= threshold ? spec.reason : undefined,
        detail: {
          previous,
          [spec.contribution]: added,
          updated: state.total,
        },
      };
    },
    reset(state) {
      state.total = 0;
    },
    invalidate(state) {
      state.total = 0;
    },
    example: spec.example,
  };
}

const tick = activity({
  id: "tick",
  name: "Tick bars",
  summary: "A fixed number of trade records.",
  docs: "/features/sampling/tick-bars/",
  statistic: "trades in the bar",
  contribution: "count",
  reason: "trade count reached",
  param: {
    key: "trades",
    symbol: "N",
    label: "Trades per bar",
    type: "integer",
    min: 1,
    max: 1_000_000,
    step: 1,
    default: 20,
    unit: "trade records",
    meaning: "Number of trade records that completes a bar",
    raising: "Fewer bars with more trades each",
  },
  weight: () => 1,
  example: {
    events: [
      trade(0, 100, 5),
      trade(0, 100, 1),
      { kind: "timer", t: 1000 },
      trade(1200, 101, 40),
      trade(1300, 101, 2),
      trade(1300, 102, 2),
      trade(2500, 101, 1),
      trade(2600, 101, 3),
    ],
    params: { trades: 3 },
    closes: [3, 6],
  },
});

const volume = activity({
  id: "volume",
  name: "Volume bars",
  summary: "A fixed quantity traded.",
  docs: "/features/sampling/volume-bars/",
  statistic: "quantity in the bar",
  contribution: "quantity",
  reason: "volume threshold reached",
  param: {
    key: "volume",
    symbol: "V",
    label: "Quantity per bar",
    type: "integer",
    min: 1,
    max: 1_000_000_000,
    step: 1,
    default: 100,
    unit: "integer quantity units (base asset or contracts)",
    meaning: "Executed quantity that completes a bar",
    raising: "Fewer bars with more quantity each",
  },
  weight: (e) => e.qty,
  example: {
    events: [
      trade(0, 100, 4),
      trade(100, 101, 6),
      trade(200, 101, 3),
      trade(300, 103, 25),
      trade(400, 102, 10),
      trade(500, 102, 9),
    ],
    params: { volume: 10 },
    closes: [1, 3, 4],
  },
});

const dollar = activity({
  id: "dollar",
  name: "Dollar bars",
  summary: "A fixed executed notional in the quote currency.",
  docs: "/features/sampling/dollar-bars/",
  statistic: "notional in the bar",
  contribution: "notional",
  reason: "notional threshold reached",
  param: {
    key: "notional",
    symbol: "D",
    label: "Notional per bar",
    type: "integer",
    min: 1,
    max: 1_000_000_000_000,
    step: 1000,
    default: 100_000,
    unit: "price ticks × quantity units (linear contract, multiplier 1)",
    meaning: "Executed notional that completes a bar",
    raising: "Fewer bars with more notional each",
  },
  weight: (e) => e.price * e.qty,
  example: {
    events: [
      trade(0, 100, 4),
      trade(100, 101, 5),
      trade(200, 102, 1),
      trade(300, 100, 10),
      trade(400, 99, 3),
      trade(500, 98, 4),
      trade(600, 97, 20),
    ],
    params: { notional: 1000 },
    closes: [2, 3, 6],
  },
});

export const standard: Operator[] = [time, tick, volume, dollar];
