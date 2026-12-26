// Absorption bars from the original Spectra research draft. One impulse per
// trade, scored when the first book after that trade arrives, then accumulated
// as a signed imbalance or as two dominant-side sums.
import type { Level, MarketEvent, Operator, ParamSpec, Params } from "../types";

/** Guard added to every denominator, as in the draft. */
const EPSILON = 1e-8;

type Quotes = { bids: Level[]; asks: Level[] };

type Flow = {
  /** Latest two-sided book: the "k-1" observation of the next scored trade. */
  book: Quotes | null;
  /** Trades waiting for a book that shows the market's response. */
  pending: { side: 1 | -1; qty: number }[];
  vBuy: number;
  vSell: number;
  sigma: number;
  /** Trades scored since the start of the feed segment (for warm-up). */
  seen: number;
};

type Terms = {
  x: number;
  dom: number;
  stick: number;
  depth: number;
  refill: number;
  a: number;
};

const freshFlow = (): Flow => ({
  book: null,
  pending: [],
  vBuy: 0,
  vSell: 0,
  sigma: 0,
  seen: 0,
});

const alpha = (halfLife: number) => 1 - 2 ** (-1 / halfLife);
const mid = (b: Quotes) => (b.bids[0][0] + b.asks[0][0]) / 2;

/** Distance-weighted size of the top levels, measured from that book's mid. */
function depthSum(levels: Level[], m: number, p: Params) {
  return levels
    .slice(0, p.levels)
    .reduce(
      (sum, [price, size]) =>
        sum + Math.exp(-p.lambdaD * Math.abs(price - m)) * size,
      0,
    );
}

function score(
  flow: Flow,
  trade: { side: 1 | -1; qty: number },
  before: Quotes,
  after: Quotes,
  p: Params,
): Terms {
  const { side, qty } = trade;
  const aV = alpha(p.hV);
  flow.vBuy = (1 - aV) * flow.vBuy + (side === 1 ? aV * qty : 0);
  flow.vSell = (1 - aV) * flow.vSell + (side === -1 ? aV * qty : 0);
  const dom =
    Math.abs(flow.vBuy - flow.vSell) / (flow.vBuy + flow.vSell + EPSILON);

  const m0 = mid(before);
  const m1 = mid(after);
  const move = Math.abs(m1 - m0);
  const aS = alpha(p.hSigma);
  flow.sigma = (1 - aS) * flow.sigma + aS * move;
  const stick = Math.exp(-move / (flow.sigma + EPSILON));

  const bid = depthSum(after.bids, m1, p);
  const ask = depthSum(after.asks, m1, p);
  const imbalance = (bid - ask) / (bid + ask + EPSILON);
  const depth = 1 / (1 + Math.exp(-p.gateSign * p.beta * side * imbalance));

  // The same physical side before and after: asks for a buy, bids for a sell.
  const opposite =
    side === 1
      ? depthSum(before.asks, m0, p) - ask
      : depthSum(before.bids, m0, p) - bid;
  const refill = Math.exp(-p.gamma * Math.max(opposite / (qty + EPSILON), 0));

  const x = side * qty;
  return { x, dom, stick, depth, refill, a: -x * dom * stick * depth * refill };
}

/** Feed one event; `use` receives each impulse that becomes observable. */
function observe(
  flow: Flow,
  event: MarketEvent,
  p: Params,
  use: (terms: Terms, qty: number) => void,
) {
  if (event.kind === "trade") {
    if (event.venue === "B" || event.side === 0 || !flow.book) return;
    flow.pending.push({ side: event.side, qty: event.qty });
  } else if (event.kind === "book" && event.venue !== "B") {
    const { bids, asks } = event;
    const after = bids.length && asks.length ? { bids, asks } : null;
    if (after && flow.book)
      for (const trade of flow.pending) {
        const terms = score(flow, trade, flow.book, after, p);
        if (flow.seen++ >= p.warmup) use(terms, trade.qty);
      }
    flow.pending = [];
    flow.book = after;
  }
}

const describe = (t: Terms): Record<string, number | string> => ({
  x: t.x,
  Dom: t.dom,
  "G stick": t.stick,
  "G depth": t.depth,
  "G refill": t.refill,
  a: t.a,
});

const param = (
  key: string,
  symbol: string,
  label: string,
  type: ParamSpec["type"],
  [min, max, step, value]: number[],
  unit: string,
  meaning: string,
  raising: string,
  optional?: boolean,
): ParamSpec => ({
  key,
  symbol,
  label,
  type,
  min,
  max,
  step,
  default: value,
  unit,
  meaning,
  raising,
  optional,
});

const impulseParams: ParamSpec[] = [
  param(
    "hV",
    "h_V",
    "Aggression half-life",
    "number",
    [0.1, 1000, 0.1, 20],
    "trades",
    "Memory of buy and sell volume used by Dom",
    "Dominance reacts more slowly",
  ),
  param(
    "hSigma",
    "h_σ",
    "Mid-change half-life",
    "number",
    [0.1, 1000, 0.1, 20],
    "trades",
    "Memory of the typical absolute mid change",
    "The stickiness scale adapts more slowly",
  ),
  param(
    "levels",
    "L",
    "Depth levels",
    "integer",
    [1, 50, 1, 5],
    "levels",
    "Book levels summed on each side",
    "Deeper liquidity enters the depth sums",
  ),
  param(
    "lambdaD",
    "λ_D",
    "Depth decay",
    "number",
    [0, 10, 0.1, 0.5],
    "1 / tick",
    "Exponential down-weighting with distance from the mid",
    "Only liquidity near the touch counts",
  ),
  param(
    "beta",
    "β",
    "Depth gate sharpness",
    "number",
    [0, 20, 0.5, 2],
    "none",
    "Slope of the logistic depth gate; 0 makes the gate 0.5",
    "Depth imbalance matters more",
  ),
  param(
    "gamma",
    "γ",
    "Refill penalty",
    "number",
    [0, 20, 0.1, 1],
    "none",
    "Penalty for net loss of depth on the consumed side; 0 disables the gate",
    "Visible depletion lowers the score more",
  ),
  param(
    "gateSign",
    "g",
    "Depth gate direction",
    "integer",
    [-1, 1, 2, 1],
    "none",
    "1 is the draft's gate; -1 is the opposite-side variant; 0 is constant 0.5",
    "1 rewards depth behind the aggressor, -1 depth in front of it",
  ),
  param(
    "warmup",
    "W",
    "Impulse warm-up",
    "integer",
    [0, 10000, 1, 10],
    "scored trades",
    "Impulses that update state but are not accumulated (demonstration rule)",
    "More history before the first bar statistic",
  ),
];

const barParams = (floor: number): ParamSpec[] => [
  param(
    "hT",
    "h_T",
    "Expected-length half-life",
    "number",
    [0.1, 1000, 0.1, 5],
    "bars",
    "Memory of past bar lengths in scored trades",
    "Expected length adapts more slowly",
  ),
  param(
    "hA",
    "h_a",
    "Impulse expectation half-life",
    "number",
    [0.1, 10000, 0.1, 50],
    "scored trades",
    "Memory of the impulse expectations",
    "The threshold adapts more slowly",
  ),
  param(
    "tInit",
    "T_init",
    "Initial expected length",
    "number",
    [1, 100000, 1, 10],
    "scored trades",
    "Starting value of the expected bar length",
    "A larger first threshold",
  ),
  param(
    "floor",
    "τ_min",
    "Threshold floor",
    "number",
    [0.000001, 1000000, 0.5, floor],
    "size units",
    "Lower bound on the threshold (not in the draft)",
    "Fewer very short bars when the expectation is near zero",
  ),
  param(
    "minTrades",
    "T_min",
    "Minimum scored trades",
    "integer",
    [1, 100000, 1, 1],
    "scored trades",
    "Shortest bar allowed to close",
    "Suppresses very short bars",
    true,
  ),
  param(
    "minVolume",
    "V_min",
    "Minimum volume",
    "number",
    [0, 1000000, 1, 0],
    "size units",
    "Scored volume required before closing",
    "Suppresses closes on little volume",
    true,
  ),
];

type Bar = { count: number; volume: number; threshold: number };

type Imbalance = Flow & Bar & { theta: number; expectedT: number; mu: number };

const imbalanceThreshold = (s: Imbalance, p: Params) =>
  Math.max(p.floor, s.expectedT * Math.abs(s.mu));

/** Draft-shaped example: the same events drive both constructions. */
const bids: Level[] = [[99, 20]];
const touch: Level[] = [[101, 20]];
const b = (t: number, bid = bids, ask = touch): MarketEvent => ({
  kind: "book",
  t,
  bids: bid,
  asks: ask,
});
const tr = (
  t: number,
  side: 1 | -1,
  qty: number,
  price: number,
): MarketEvent => ({ kind: "trade", t, side, qty, price });
const events: MarketEvent[] = [
  b(0),
  tr(1, 1, 10, 101),
  b(2),
  tr(3, 1, 10, 101),
  b(4, bids, [[101, 10]]),
  tr(5, 1, 10, 101),
  b(6, [[100, 20]], [[102, 10]]),
  tr(7, -1, 10, 100),
  b(8, [[100, 20]], [[102, 10]]),
  tr(9, 1, 10, 102),
  b(10, [[100, 20]], [[102, 10]]),
  tr(11, 1, 20, 102),
  b(12, [[100, 20]], [[102, 10]]),
];
const exampleImpulse = {
  hV: 1,
  hSigma: 1,
  levels: 1,
  lambdaD: 0,
  beta: 0,
  gamma: 1,
  gateSign: 1,
  warmup: 0,
  hT: 1,
  hA: 1,
  tInit: 4,
  floor: 1,
  minTrades: 1,
  minVolume: 0,
};

const absorptionImbalance: Operator<Imbalance> = {
  id: "absorption-imbalance",
  name: "Absorption imbalance bars",
  category: "Absorption",
  summary:
    "Closes when the signed absorption sum reaches its expected magnitude.",
  inputs: ["trades", "book"],
  provenance: "Spectra research proposal",
  docs: "/features/sampling/absorption-imbalance-bars/",
  statistic: "Signed absorption sum Θ",
  params: [
    ...impulseParams,
    ...barParams(3),
    param(
      "muInit",
      "μ_init",
      "Initial expected impulse",
      "number",
      [-10000, 10000, 0.1, 0.3],
      "size units",
      "Starting value of the signed impulse expectation",
      "A larger first threshold in magnitude",
    ),
  ],
  init(p) {
    const s = {
      ...freshFlow(),
      count: 0,
      volume: 0,
      threshold: 0,
      theta: 0,
      expectedT: p.tInit,
      mu: p.muInit,
    };
    s.threshold = imbalanceThreshold(s, p);
    return s;
  },
  step(s, event, p) {
    let last: Terms | undefined;
    observe(s, event, p, (terms, qty) => {
      s.theta += terms.a;
      s.mu += alpha(p.hA) * (terms.a - s.mu);
      s.count += 1;
      s.volume += qty;
      last = terms;
    });
    const close =
      last &&
      s.count >= p.minTrades &&
      s.volume >= p.minVolume &&
      Math.abs(s.theta) >= s.threshold;
    return {
      value: p.warmup > 0 && s.seen <= p.warmup ? null : s.theta,
      threshold: s.threshold,
      close: close ? "absorption imbalance" : undefined,
      detail: last && describe(last),
    };
  },
  reset(s, p) {
    s.expectedT += alpha(p.hT) * (s.count - s.expectedT);
    s.theta = 0;
    s.count = 0;
    s.volume = 0;
    s.threshold = imbalanceThreshold(s, p);
  },
  invalidate(s, p) {
    Object.assign(s, freshFlow(), { theta: 0, count: 0, volume: 0 });
    s.threshold = imbalanceThreshold(s, p);
  },
  example: {
    events,
    params: { ...exampleImpulse, muInit: 3 },
    closes: [12],
  },
};

type Run = Flow &
  Bar & {
    positive: number;
    negative: number;
    expectedT: number;
    pi: number;
    meanPositive: number;
    meanNegative: number;
  };

const runThreshold = (s: Run, p: Params) =>
  Math.max(
    p.floor,
    s.expectedT * Math.max(s.pi * s.meanPositive, (1 - s.pi) * s.meanNegative),
  );

const absorptionRun: Operator<Run> = {
  id: "absorption-run",
  name: "Absorption run bars",
  category: "Absorption",
  summary:
    "Closes when absorption accumulated on one side reaches its expectation.",
  inputs: ["trades", "book"],
  provenance: "Spectra research proposal",
  docs: "/features/sampling/absorption-run-bars/",
  statistic: "Dominant-side absorption θ",
  params: [
    ...impulseParams,
    ...barParams(3),
    param(
      "piInit",
      "π_init",
      "Initial positive share",
      "number",
      [0, 1, 0.05, 0.5],
      "probability",
      "Starting probability that an impulse is positive",
      "More weight on the positive side of the expectation",
    ),
    param(
      "aInit",
      "a_init",
      "Initial impulse magnitude",
      "number",
      [0, 10000, 0.1, 0.5],
      "size units",
      "Starting mean magnitude of both signs",
      "A larger first threshold",
    ),
  ],
  init(p) {
    const s = {
      ...freshFlow(),
      count: 0,
      volume: 0,
      threshold: 0,
      positive: 0,
      negative: 0,
      expectedT: p.tInit,
      pi: p.piInit,
      meanPositive: p.aInit,
      meanNegative: p.aInit,
    };
    s.threshold = runThreshold(s, p);
    return s;
  },
  step(s, event, p) {
    let last: Terms | undefined;
    observe(s, event, p, (terms, qty) => {
      const { a } = terms;
      const k = alpha(p.hA);
      if (a > 0) {
        s.positive += a;
        s.meanPositive += k * (a - s.meanPositive);
      } else if (a < 0) {
        s.negative -= a;
        s.meanNegative += k * (-a - s.meanNegative);
      }
      // As drafted: a zero impulse counts as "not positive".
      s.pi += k * ((a > 0 ? 1 : 0) - s.pi);
      s.count += 1;
      s.volume += qty;
      last = terms;
    });
    const theta = Math.max(s.positive, s.negative);
    const close =
      last &&
      s.count >= p.minTrades &&
      s.volume >= p.minVolume &&
      theta >= s.threshold;
    return {
      value: p.warmup > 0 && s.seen <= p.warmup ? null : theta,
      threshold: s.threshold,
      positive: s.positive,
      negative: s.negative,
      close: close ? "absorption run" : undefined,
      detail: last && {
        ...describe(last),
        "A+": s.positive,
        "A-": s.negative,
      },
    };
  },
  reset(s, p) {
    s.expectedT += alpha(p.hT) * (s.count - s.expectedT);
    s.positive = 0;
    s.negative = 0;
    s.count = 0;
    s.volume = 0;
    s.threshold = runThreshold(s, p);
  },
  invalidate(s, p) {
    Object.assign(s, freshFlow(), {
      positive: 0,
      negative: 0,
      count: 0,
      volume: 0,
    });
    s.threshold = runThreshold(s, p);
  },
  example: {
    events,
    params: { ...exampleImpulse, piInit: 0.5, aInit: 3 },
    closes: [4, 12],
  },
};

export const absorption: Operator[] = [absorptionImbalance, absorptionRun];
