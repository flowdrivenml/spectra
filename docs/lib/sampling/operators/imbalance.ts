import type {
  Market,
  MarketEvent,
  Operator,
  ParamSpec,
  Params,
} from "../types";

export type Weight = "tick" | "volume" | "dollar";
type Trade = Extract<MarketEvent, { kind: "trade" }>;

/** EWMA weight for a half-life expressed in updates. */
export const alpha = (halfLife: number) => 1 - 2 ** (-1 / halfLife);

/** Trade direction state. It is continuous: bar closure never clears it. */
export type SignState = { previous: number | null; sign: -1 | 0 | 1 };

/**
 * signSource 0: tick rule (an unchanged price repeats the previous sign).
 * signSource 1: the reported aggressor side. 0 means unknown.
 */
export function direction(state: SignState, trade: Trade, source: number) {
  if (source === 1) return trade.side;
  if (state.previous !== null && trade.price !== state.previous)
    state.sign = trade.price > state.previous ? 1 : -1;
  state.previous = trade.price;
  return state.sign;
}

/** Trades on the second venue of cross-venue scenarios are not this tape. */
export const isTrade = (event: MarketEvent): event is Trade =>
  event.kind === "trade" && event.venue !== "B";

export const size = (weight: Weight, trade: Trade) =>
  weight === "tick"
    ? 1
    : weight === "volume"
      ? trade.qty
      : trade.price * trade.qty;

export const units = {
  tick: "trades",
  volume: "base units",
  dollar: "price ticks × units",
} as const;

/** Parameters common to imbalance and run bars. */
export function sharedParams(
  weight: Weight,
  initialTrades: number,
  halfLifeBars: number,
  halfLifeTrades: number,
  minTrades: number,
): ParamSpec[] {
  const sized: ParamSpec[] =
    weight === "tick"
      ? []
      : [
          {
            key: "minVolume",
            symbol: "V_min",
            label: "Minimum bar volume",
            type: "number",
            min: 0,
            max: 1e9,
            step: 1,
            default: 0,
            unit: "base units",
            meaning: "Signed volume required before the bar may close",
            raising: "Forbids small bars; lengthens them",
            optional: true,
          },
        ];
  return [
    {
      key: "signSource",
      symbol: "σ",
      label: "Sign source",
      type: "integer",
      min: 0,
      max: 1,
      step: 1,
      default: 0,
      unit: "0 tick rule, 1 aggressor side",
      meaning: "Where the trade direction comes from",
      raising: "Switches from inferred to reported direction",
    },
    {
      key: "halfLifeBars",
      symbol: "h_T",
      label: "Bar-length half-life",
      type: "number",
      min: 0.1,
      max: 1000,
      step: 0.5,
      default: halfLifeBars,
      unit: "closed bars",
      meaning: "Memory of the expected number of signed trades per bar",
      raising: "Expected length reacts more slowly",
    },
    {
      key: "halfLifeTrades",
      symbol: "h_b",
      label: "Direction half-life",
      type: "number",
      min: 0.1,
      max: 100000,
      step: 1,
      default: halfLifeTrades,
      unit: "signed trades",
      meaning: "Memory of the expected per-trade quantities",
      raising: "Expectations react more slowly",
    },
    {
      key: "initialTrades",
      symbol: "T₀",
      label: "Initial expected trades",
      type: "number",
      min: 1,
      max: 1e7,
      step: 1,
      default: initialTrades,
      unit: "signed trades",
      meaning: "Expected bar length before any bar has closed",
      raising: "Raises the first thresholds",
    },
    {
      key: "minTrades",
      symbol: "T_min",
      label: "Minimum signed trades",
      type: "integer",
      min: 1,
      max: 1e6,
      step: 1,
      default: minTrades,
      unit: "signed trades",
      meaning: "Shortest bar permitted to close",
      raising: "Forbids short bars",
    },
    ...sized,
    {
      key: "fixed",
      symbol: "θ_fix",
      label: "Fixed threshold",
      type: "number",
      min: 0,
      max: 1e12,
      step: 1,
      default: 0,
      unit: units[weight],
      meaning: "Constant threshold; 0 selects the adaptive rule",
      raising: "Lengthens bars",
      optional: true,
    },
  ];
}

type State = SignState & {
  trades: number;
  theta: number;
  volume: number;
  expectedTrades: number;
  mean: number;
  threshold: number;
};

/**
 * E[T] · |E[b·w]|. The floor of 1 applies to tick counts only, where it
 * changes nothing except the degenerate zero expectation.
 */
function threshold(
  weight: Weight,
  expectedTrades: number,
  mean: number,
  params: Params,
) {
  if (params.fixed > 0) return params.fixed;
  const value = expectedTrades * Math.abs(mean);
  return weight === "tick" ? Math.max(1, value) : value;
}

function imbalanceBars(
  weight: Weight,
  name: string,
  initialMean: ParamSpec,
  example: Operator["example"],
): Operator<State> {
  const nextExpected = (s: State, p: Params) => {
    const a = alpha(p.halfLifeBars);
    return s.trades
      ? (1 - a) * s.expectedTrades + a * s.trades
      : s.expectedTrades;
  };
  const clear = (s: State, p: Params) => {
    s.trades = 0;
    s.theta = 0;
    s.volume = 0;
    s.threshold = threshold(weight, s.expectedTrades, s.mean, p);
  };
  return {
    id: `${weight}-imbalance`,
    name,
    category: "Imbalance",
    summary: `Closes when signed ${units[weight]} reach the imbalance expected at bar open.`,
    inputs: ["trades"],
    provenance: "Literature-based adaptation",
    docs: `/features/sampling/${weight}-imbalance-bars/`,
    statistic: `${name.replace(" bars", "")} θ`,
    params: [
      ...sharedParams(weight, 20, 10, 50, weight === "tick" ? 3 : 2),
      initialMean,
    ],
    init(params) {
      return {
        previous: null,
        sign: 0,
        trades: 0,
        theta: 0,
        volume: 0,
        expectedTrades: params.initialTrades,
        mean: params.initialMean,
        threshold: threshold(
          weight,
          params.initialTrades,
          params.initialMean,
          params,
        ),
      };
    },
    step(s, event, params, _market: Market) {
      const current = () => ({
        value: s.trades ? s.theta : null,
        threshold: s.threshold,
      });
      // Bars are built from trades only.
      if (!isTrade(event)) return { ...current(), include: false };
      const b = direction(s, event, params.signSource);
      // Counted in the bar's OHLCV, but carries no direction.
      if (b === 0) return { ...current(), detail: { b: "none" } };
      const x = b * size(weight, event);
      const a = alpha(params.halfLifeTrades);
      s.trades += 1;
      s.theta += x;
      s.volume += event.qty;
      s.mean = (1 - a) * s.mean + a * x;
      const tau = s.threshold;
      const closes =
        s.trades >= params.minTrades &&
        s.volume >= (params.minVolume ?? 0) &&
        s.theta !== 0 &&
        Math.abs(s.theta) >= tau;
      return {
        value: s.theta,
        threshold: tau,
        close: closes
          ? s.theta > 0
            ? "buy imbalance"
            : "sell imbalance"
          : undefined,
        detail: {
          b,
          ...(weight === "tick" ? {} : { "b·w": x }),
          T: s.trades,
          "E[b·w]": s.mean,
          ...(closes
            ? {
                "next τ": threshold(
                  weight,
                  nextExpected(s, params),
                  s.mean,
                  params,
                ),
              }
            : {}),
        },
      };
    },
    reset(s, params) {
      s.expectedTrades = nextExpected(s, params);
      clear(s, params);
    },
    invalidate(s, params) {
      // The previous price may be stale; slow estimates survive.
      s.previous = null;
      s.sign = 0;
      clear(s, params);
    },
    example,
  };
}

const initialMean = (
  weight: Weight,
  value: number,
  bound: number,
): ParamSpec => ({
  key: "initialMean",
  symbol: "μ₀",
  label: "Initial signed expectation",
  type: "number",
  min: -bound,
  max: bound,
  step: weight === "tick" ? 0.05 : 1,
  default: value,
  unit: weight === "tick" ? "none" : `${units[weight]} per signed trade`,
  meaning: "Expected signed contribution of one trade before any data",
  raising: "A larger magnitude raises early thresholds",
});

const trade = (
  t: number,
  price: number,
  qty: number,
  side: 1 | -1 | 0,
): MarketEvent => ({ kind: "trade", t, price, qty, side });

/** Small hand-checked configuration: both half-lives give a weight of 1/2. */
const hand = (extra: Params): Params => ({
  signSource: 1,
  halfLifeBars: 1,
  halfLifeTrades: 1,
  minTrades: 1,
  fixed: 0,
  ...extra,
});

export const imbalance: Operator[] = [
  imbalanceBars("tick", "Tick imbalance bars", initialMean("tick", 0.3, 1), {
    events: [
      1000, 1001, 1000, 1001, 1001, 1002, 1003, 1003, 1002, 1001, 1000, 999,
    ].map((price, i) =>
      trade(i * 100, price, 1, i === 0 || (price > 1000 && i < 8) ? 1 : -1),
    ),
    params: hand({ signSource: 0, initialTrades: 4, initialMean: 0.5 }),
    closes: [4, 7, 11],
  }),
  imbalanceBars(
    "volume",
    "Volume imbalance bars",
    initialMean("volume", 1, 1e9),
    {
      events: [
        trade(0, 100, 4, 1),
        trade(100, 100, 2, -1),
        trade(200, 101, 6, 1),
        trade(300, 100, 5, -1),
        trade(400, 100, 3, -1),
        trade(500, 99, 2, -1),
        trade(600, 101, 20, 1),
        trade(700, 101, 5, 1),
      ],
      params: hand({
        initialTrades: 3,
        initialMean: 2,
        minVolume: 0,
      }),
      closes: [2, 5, 6],
    },
  ),
  imbalanceBars(
    "dollar",
    "Dollar imbalance bars",
    initialMean("dollar", 1000, 1e12),
    {
      events: [
        trade(0, 100, 4, 1),
        trade(100, 100, 2, -1),
        trade(200, 101, 3, 1),
        trade(300, 102, 1, 1),
        trade(400, 100, 5, -1),
        trade(500, 99, 2, -1),
        trade(600, 99, 3, -1),
        trade(700, 100, 1, 1),
      ],
      params: hand({
        initialTrades: 3,
        initialMean: 200,
        minVolume: 0,
      }),
      closes: [3, 4, 6],
    },
  ),
];
