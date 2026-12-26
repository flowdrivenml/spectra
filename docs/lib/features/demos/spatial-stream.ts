// Helpers for the spatial and liquidity stream demonstrations.
import type { Level, MarketEvent, ParamSpec } from "../../sampling/types";
import type { Output, Params, StreamDemo } from "../types";

export const bids = (
  t: number,
  levels: Level[],
  asks: Level[] = [[101, 20]],
  venue: "A" | "B" = "A",
): MarketEvent => ({ kind: "book", t, venue, bids: levels, asks });
export const sell = (
  t: number,
  qty: number,
  price = 99,
  venue: "A" | "B" = "A",
): MarketEvent => ({ kind: "trade", t, venue, side: -1, price, qty });
export const buy = (t: number, qty: number, price = 101): MarketEvent => ({
  kind: "trade",
  t,
  side: 1,
  price,
  qty,
});

export const option = (
  key: string,
  label: string,
  value: number,
  min: number,
  max: number,
  step: number,
  meaning: string,
  unit = "code",
): ParamSpec => ({
  key,
  symbol: key,
  label,
  type: Number.isInteger(step) ? "integer" : "number",
  min,
  max,
  step,
  default: value,
  unit,
  meaning,
  raising: "See the specification page.",
});
export const priceParam = option(
  "price",
  "Tracked bid price",
  99,
  95,
  101,
  1,
  "The price level being followed",
  "ticks",
);

export const streamDemo = <S>(
  id: string,
  title: string,
  params: ParamSpec[],
  events: MarketEvent[],
  values: (number | null)[],
  init: () => S,
  step: (
    state: S,
    event: MarketEvent,
    p: Params,
  ) => { state: S; value: number | null; vars: object },
): StreamDemo<S> => ({
  kind: "stream",
  id,
  title,
  params,
  init,
  step: step as StreamDemo<S>["step"],
  example: {
    events,
    params: Object.fromEntries(params.map((p) => [p.key, p.default])),
    values,
  },
});
