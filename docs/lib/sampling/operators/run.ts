import type { Operator, ParamSpec, Params, MarketEvent } from "../types";
import {
  alpha,
  direction,
  isTrade,
  sharedParams,
  size,
  units,
  type SignState,
  type Weight,
} from "./imbalance";

type State = SignState & {
  trades: number;
  buy: number;
  sell: number;
  volume: number;
  expectedTrades: number;
  buyShare: number;
  buySize: number;
  sellSize: number;
  threshold: number;
};

/** E[T] · max(P[buy] E[w | buy], (1 − P[buy]) E[w | sell]). */
function threshold(s: Omit<State, "threshold">, params: Params) {
  if (params.fixed > 0) return params.fixed;
  return (
    s.expectedTrades *
    Math.max(s.buyShare * s.buySize, (1 - s.buyShare) * s.sellSize)
  );
}

const initialShare: ParamSpec = {
  key: "initialBuyShare",
  symbol: "P₀",
  label: "Initial buy probability",
  type: "number",
  min: 0,
  max: 1,
  step: 0.05,
  default: 0.5,
  unit: "none",
  meaning: "Expected share of buy-signed trades before any data",
  raising: "Changes which side sets the first threshold",
};

const initialSize = (
  weight: Weight,
  side: "Buy" | "Sell",
  value: number,
): ParamSpec => ({
  key: `initial${side}Size`,
  symbol: side === "Buy" ? "w⁺₀" : "w⁻₀",
  label: `Initial mean ${side.toLowerCase()} size`,
  type: "number",
  min: 0.000001,
  max: 1e12,
  step: 1,
  default: value,
  unit: `${units[weight]} per trade`,
  meaning: `Expected ${side.toLowerCase()}-trade weight before any data`,
  raising: "Raises early thresholds",
});

function runBars(
  weight: Weight,
  name: string,
  meanSize: number,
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
    s.buy = 0;
    s.sell = 0;
    s.volume = 0;
    s.threshold = threshold(s, p);
  };
  const current = (s: State) => ({
    value: s.trades ? Math.max(s.buy, s.sell) : null,
    threshold: s.threshold,
    positive: s.buy,
    negative: s.sell,
  });
  return {
    id: `${weight}-run`,
    name,
    category: "Run",
    summary: `Closes when the larger one-sided total of ${units[weight]} reaches its expectation at bar open.`,
    inputs: ["trades"],
    provenance: "Literature-based adaptation",
    docs: `/features/sampling/${weight}-run-bars/`,
    statistic: `Dominant-side ${weight === "tick" ? "count" : weight === "volume" ? "volume" : "notional"} θ`,
    params: [
      ...sharedParams(weight, 20, 10, 50, 5),
      initialShare,
      ...(weight === "tick"
        ? []
        : [
            initialSize(weight, "Buy", meanSize),
            initialSize(weight, "Sell", meanSize),
          ]),
    ],
    init(params) {
      const state = {
        previous: null,
        sign: 0 as const,
        trades: 0,
        buy: 0,
        sell: 0,
        volume: 0,
        expectedTrades: params.initialTrades,
        buyShare: params.initialBuyShare,
        buySize: params.initialBuySize ?? 1,
        sellSize: params.initialSellSize ?? 1,
      };
      return { ...state, threshold: threshold(state, params) };
    },
    step(s, event: MarketEvent, params) {
      if (!isTrade(event)) return { ...current(s), include: false };
      const b = direction(s, event, params.signSource);
      if (b === 0) return { ...current(s), detail: { b: "none" } };
      const w = size(weight, event);
      const a = alpha(params.halfLifeTrades);
      s.trades += 1;
      s.volume += event.qty;
      s.buyShare = (1 - a) * s.buyShare + a * (b === 1 ? 1 : 0);
      // Each conditional mean is updated only by trades of its own side.
      if (b === 1) {
        s.buy += w;
        s.buySize = (1 - a) * s.buySize + a * w;
      } else {
        s.sell += w;
        s.sellSize = (1 - a) * s.sellSize + a * w;
      }
      const value = Math.max(s.buy, s.sell);
      const closes =
        s.trades >= params.minTrades &&
        s.volume >= (params.minVolume ?? 0) &&
        value >= s.threshold;
      return {
        ...current(s),
        close: closes ? (s.buy >= s.sell ? "buy run" : "sell run") : undefined,
        detail: {
          b,
          ...(weight === "tick" ? {} : { w }),
          T: s.trades,
          "S+": s.buy,
          "S−": s.sell,
          "P[buy]": s.buyShare,
          ...(weight === "tick"
            ? {}
            : { "E[w|buy]": s.buySize, "E[w|sell]": s.sellSize }),
          ...(closes
            ? {
                "next τ": threshold(
                  { ...s, expectedTrades: nextExpected(s, params) },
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
      s.previous = null;
      s.sign = 0;
      clear(s, params);
    },
    example,
  };
}

const trade = (
  t: number,
  price: number,
  qty: number,
  side: 1 | -1,
): MarketEvent => ({ kind: "trade", t, price, qty, side });

const hand = (extra: Params): Params => ({
  signSource: 1,
  halfLifeBars: 1,
  halfLifeTrades: 1,
  initialTrades: 4,
  initialBuyShare: 0.5,
  minTrades: 1,
  fixed: 0,
  ...extra,
});

export const runs: Operator[] = [
  runBars("tick", "Tick run bars", 1, {
    events: [
      1000, 1001, 1000, 1001, 1000, 1001, 1000, 1001, 1000, 999, 999, 998,
    ].map((price, i) =>
      trade(i * 100, price, 1, price === 1001 || i === 0 ? 1 : -1),
    ),
    params: hand({ signSource: 0 }),
    closes: [3, 8, 11],
  }),
  runBars("volume", "Volume run bars", 3.5, {
    events: [
      trade(0, 100, 4, 1),
      trade(100, 100, 5, -1),
      trade(200, 101, 2, 1),
      trade(300, 100, 4, -1),
      trade(400, 101, 3, 1),
      trade(500, 100, 3, -1),
      trade(600, 99, 20, -1),
      trade(700, 100, 2, 1),
    ],
    params: hand({
      initialBuySize: 3,
      initialSellSize: 3,
      minVolume: 0,
    }),
    closes: [2, 5, 6],
  }),
  runBars("dollar", "Dollar run bars", 3500, {
    events: [
      trade(0, 100, 4, 1),
      trade(100, 100, 5, -1),
      trade(200, 101, 2, 1),
      trade(300, 100, 4, -1),
      trade(400, 101, 1, 1),
      trade(500, 99, 3, -1),
      trade(600, 99, 2, -1),
      trade(700, 98, 5, -1),
      trade(800, 98, 1, -1),
    ],
    params: hand({
      initialBuySize: 300,
      initialSellSize: 300,
      minVolume: 0,
    }),
    closes: [2, 5, 8],
  }),
];
