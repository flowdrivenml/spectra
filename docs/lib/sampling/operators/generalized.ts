// Clocks that accumulate one causal quantity and close at a fixed threshold.
import type { Level, MarketEvent, Operator, ParamSpec } from "../types";

const threshold = (
  symbol: string,
  unit: string,
  meaning: string,
  [min, max, step, value]: number[],
): ParamSpec => ({
  key: "theta",
  symbol,
  label: "Threshold",
  type: "number",
  min,
  max,
  step,
  default: value,
  unit,
  meaning,
  raising: "Fewer, longer bars",
});

const trade = (
  t: number,
  side: 1 | -1 | 0,
  qty: number,
  price: number,
): MarketEvent => ({ kind: "trade", t, side, qty, price });
const book = (t: number, bids: Level[], asks: Level[]): MarketEvent => ({
  kind: "book",
  t,
  bids,
  asks,
});
const quote = (t: number, bp: number, bq: number, ap: number, aq: number) =>
  book(t, [[bp, bq]], [[ap, aq]]);

const eventCount: Operator<{ count: number }> = {
  id: "event-count",
  name: "Event-count bars",
  category: "Generalized",
  summary: "Closes after a fixed number of venue messages, trades and books.",
  inputs: ["trades", "book"],
  provenance: "Literature-based adaptation",
  docs: "/features/sampling/event-count-bars/",
  statistic: "Events",
  params: [
    {
      ...threshold(
        "N",
        "events",
        "Trade and book events per bar",
        [1, 1000000, 1, 100],
      ),
      type: "integer",
    },
  ],
  init: () => ({ count: 0 }),
  step(s, event, p) {
    const counts =
      (event.kind === "trade" || event.kind === "book") && event.venue !== "B";
    if (counts) s.count += 1;
    return {
      value: s.count,
      threshold: p.theta,
      close: counts && s.count >= p.theta ? "event count" : undefined,
    };
  },
  reset(s) {
    s.count = 0;
  },
  invalidate(s) {
    s.count = 0;
  },
  example: {
    events: [
      quote(0, 99, 10, 101, 10),
      trade(1, 1, 2, 101),
      trade(1, 1, 1, 101),
      { kind: "timer", t: 1000 },
      quote(1001, 99, 10, 101, 7),
      trade(1002, -1, 4, 99),
      quote(1002, 99, 6, 101, 7),
      trade(1003, -1, 1, 99),
      quote(1004, 99, 5, 101, 7),
    ],
    params: { theta: 4 },
    closes: [4, 8],
  },
};

type Ofi = { quote: [number, number, number, number] | null; sum: number };

const ofiBars: Operator<Ofi> = {
  id: "ofi-bars",
  name: "Order flow imbalance bars",
  category: "Generalized",
  summary: "Closes when net best-quote order flow reaches a fixed magnitude.",
  inputs: ["book"],
  provenance: "Literature-based adaptation",
  docs: "/features/sampling/order-flow-imbalance-bars/",
  statistic: "Order flow imbalance",
  params: [
    threshold(
      "θ",
      "size units",
      "Absolute OFI that closes a bar",
      [0.000001, 1000000000, 1, 80],
    ),
  ],
  init: () => ({ quote: null, sum: 0 }),
  step(s, event, p) {
    if (event.kind !== "book" || event.venue === "B")
      return { value: s.sum, threshold: p.theta };
    const bid = event.bids[0];
    const ask = event.asks[0];
    if (!bid || !ask) {
      // No predecessor may be carried across an invalid state.
      s.quote = null;
      return { value: s.sum, threshold: p.theta };
    }
    const [bp, bq] = bid;
    const [ap, aq] = ask;
    let e = 0;
    if (s.quote) {
      const [pb, qb, pa, qa] = s.quote;
      e =
        (bp >= pb ? bq : 0) -
        (bp <= pb ? qb : 0) -
        (ap <= pa ? aq : 0) +
        (ap >= pa ? qa : 0);
    }
    s.quote = [bp, bq, ap, aq];
    s.sum += e;
    return {
      value: s.sum,
      threshold: p.theta,
      close: Math.abs(s.sum) >= p.theta ? "order flow imbalance" : undefined,
      detail: { e, sum: s.sum },
    };
  },
  reset(s) {
    s.sum = 0;
  },
  invalidate(s) {
    s.quote = null;
    s.sum = 0;
  },
  example: {
    events: [
      quote(0, 99, 10, 101, 10),
      quote(1, 99, 15, 101, 10),
      trade(2, 1, 3, 101),
      quote(2, 99, 15, 101, 4),
      quote(3, 100, 8, 101, 4),
      quote(4, 100, 8, 101, 12),
      trade(5, -1, 8, 100),
      quote(5, 99, 10, 101, 12),
      quote(6, 99, 10, 100, 14),
    ],
    params: { theta: 18 },
    closes: [4, 8],
  },
};

type Variation = { mid: number | null; sum: number };

const priceVariation: Operator<Variation> = {
  id: "price-variation",
  name: "Accumulated price variation bars",
  category: "Generalized",
  summary: "Closes when the summed mid-price movement reaches a threshold.",
  inputs: ["book"],
  provenance: "Literature-based adaptation",
  docs: "/features/sampling/price-variation-bars/",
  statistic: "Accumulated variation",
  params: [
    threshold(
      "θ",
      "ticks to the power q",
      "Variation that closes a bar",
      [0.000001, 1000000000, 0.5, 10],
    ),
    {
      key: "power",
      symbol: "q",
      label: "Exponent",
      type: "integer",
      min: 1,
      max: 2,
      step: 1,
      default: 1,
      unit: "none",
      meaning: "1 sums absolute changes, 2 sums squared changes",
      raising: "Large moves dominate the clock",
    },
  ],
  init: () => ({ mid: null, sum: 0 }),
  step(s, event, p) {
    if (event.kind !== "book" || event.venue === "B")
      return { value: s.sum, threshold: p.theta };
    if (!event.bids[0] || !event.asks[0]) {
      s.mid = null;
      return { value: s.sum, threshold: p.theta };
    }
    const mid = (event.bids[0][0] + event.asks[0][0]) / 2;
    const contribution = s.mid === null ? 0 : Math.abs(mid - s.mid) ** p.power;
    s.mid = mid;
    s.sum += contribution;
    return {
      value: s.sum,
      threshold: p.theta,
      close: s.sum >= p.theta ? "price variation" : undefined,
      detail: { mid, contribution, sum: s.sum },
    };
  },
  reset(s) {
    s.sum = 0;
  },
  invalidate(s) {
    s.mid = null;
    s.sum = 0;
  },
  example: {
    events: [
      quote(0, 99, 10, 101, 10),
      quote(1, 100, 10, 102, 10),
      trade(2, 1, 1, 102),
      quote(3, 99, 10, 101, 10),
      quote(4, 99, 10, 102, 10),
      quote(5, 100, 10, 102, 10),
      quote(6, 103, 10, 105, 10),
      quote(7, 103, 10, 105, 10),
    ],
    params: { theta: 3, power: 1 },
    closes: [5, 6],
  },
};

type Turnover = { bid: number; ask: number; sum: number };

const liquidityTurnover: Operator<Turnover> = {
  id: "liquidity-turnover",
  name: "Liquidity turnover bars",
  category: "Generalized",
  summary:
    "Closes when executed size, measured against displayed depth, adds up.",
  inputs: ["trades", "book"],
  provenance: "Spectra research proposal",
  docs: "/features/sampling/liquidity-turnover-bars/",
  statistic: "Depth turnovers",
  params: [
    threshold(
      "θ",
      "displayed depths",
      "Turnover that closes a bar",
      [0.000001, 1000000, 0.1, 1],
    ),
    {
      key: "levels",
      symbol: "L",
      label: "Depth levels",
      type: "integer",
      min: 1,
      max: 50,
      step: 1,
      default: 5,
      unit: "levels",
      meaning: "Levels of the consumed side that form the denominator",
      raising: "Larger denominators, so a slower clock",
    },
  ],
  init: () => ({ bid: 0, ask: 0, sum: 0 }),
  step(s, event, p) {
    let detail: Record<string, number> | undefined;
    let added = false;
    if (event.kind === "book" && event.venue !== "B") {
      const size = (levels: Level[]) =>
        levels.slice(0, p.levels).reduce((sum, level) => sum + level[1], 0);
      s.bid = size(event.bids);
      s.ask = size(event.asks);
    } else if (event.kind === "trade" && event.venue !== "B") {
      // A buy consumes asks. Unknown side or no depth: not measurable.
      const depth = event.side === 1 ? s.ask : event.side === -1 ? s.bid : 0;
      if (depth > 0) {
        const u = event.qty / depth;
        s.sum += u;
        added = true;
        detail = { depth, u, sum: s.sum };
      }
    }
    return {
      value: s.sum,
      threshold: p.theta,
      close: added && s.sum >= p.theta ? "liquidity turnover" : undefined,
      detail,
    };
  },
  reset(s) {
    s.sum = 0;
  },
  invalidate(s) {
    s.bid = 0;
    s.ask = 0;
    s.sum = 0;
  },
  example: {
    events: [
      quote(0, 99, 20, 101, 10),
      trade(1, 1, 4, 101),
      trade(2, -1, 5, 99),
      trade(3, 0, 2, 100),
      quote(4, 99, 20, 101, 6),
      trade(5, 1, 3, 101),
      trade(6, -1, 20, 99),
      trade(7, 1, 3, 101),
    ],
    params: { theta: 1, levels: 1 },
    closes: [5, 6],
  },
};

type Surprisal = { buys: number; sells: number; seen: number; sum: number };

const surprisal: Operator<Surprisal> = {
  id: "surprisal",
  name: "Surprisal bars",
  category: "Generalized",
  summary:
    "Closes when the trade-direction sequence has delivered enough bits of surprise.",
  inputs: ["trades"],
  provenance: "Spectra research proposal",
  docs: "/features/sampling/surprisal-bars/",
  statistic: "Accumulated surprisal (bits)",
  params: [
    threshold(
      "θ",
      "bits",
      "Surprisal that closes a bar",
      [0.000001, 1000000, 1, 30],
    ),
    {
      key: "prior",
      symbol: "κ",
      label: "Pseudo-count",
      type: "number",
      min: 0.001,
      max: 1000,
      step: 0.5,
      default: 0.5,
      unit: "observations",
      meaning: "Smoothing added to each direction count",
      raising: "Probabilities stay closer to one half",
    },
    {
      key: "halfLife",
      symbol: "h",
      label: "Forgetting half-life",
      type: "number",
      min: 0,
      max: 100000,
      step: 10,
      default: 100,
      unit: "trades",
      meaning: "Decay of past counts; 0 keeps all of them",
      raising: "The model remembers longer",
    },
    {
      key: "warmup",
      symbol: "W",
      label: "Warm-up",
      type: "integer",
      min: 0,
      max: 100000,
      step: 1,
      default: 20,
      unit: "trades",
      meaning: "Trades that train the model before contributing",
      raising: "A better-trained model before the first bar statistic",
    },
  ],
  init: () => ({ buys: 0, sells: 0, seen: 0, sum: 0 }),
  step(s, event, p) {
    const ready = () => (p.warmup > 0 && s.seen <= p.warmup ? null : s.sum);
    if (event.kind !== "trade" || event.venue === "B" || event.side === 0)
      return { value: ready(), threshold: p.theta };
    // Predict from earlier trades only, then learn from this one.
    const count = event.side === 1 ? s.buys : s.sells;
    const probability = (count + p.prior) / (s.buys + s.sells + 2 * p.prior);
    const bits = -Math.log2(probability);
    const keep = p.halfLife > 0 ? 2 ** (-1 / p.halfLife) : 1;
    s.buys = s.buys * keep + (event.side === 1 ? 1 : 0);
    s.sells = s.sells * keep + (event.side === -1 ? 1 : 0);
    const counted = s.seen++ >= p.warmup;
    if (counted) s.sum += bits;
    return {
      value: ready(),
      threshold: p.theta,
      close: counted && s.sum >= p.theta ? "surprisal" : undefined,
      detail: { probability, bits, sum: s.sum },
    };
  },
  reset(s) {
    s.sum = 0;
  },
  // The direction counts are a slow estimate and do not need a predecessor.
  invalidate(s) {
    s.sum = 0;
  },
  example: {
    events: [
      trade(0, 1, 1, 100),
      trade(1, 1, 1, 100),
      trade(2, 1, 1, 100),
      trade(3, 1, 1, 100),
      trade(4, -1, 1, 99),
      trade(5, 1, 1, 100),
      trade(6, -1, 1, 99),
      trade(7, -1, 1, 99),
    ],
    params: { theta: 4, prior: 1, halfLife: 0, warmup: 0 },
    closes: [4, 7],
  },
};

export const generalized: Operator[] = [
  eventCount,
  ofiBars,
  priceVariation,
  liquidityTurnover,
  surprisal,
];
