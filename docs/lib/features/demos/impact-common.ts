import type { MarketEvent, ParamSpec } from "../../sampling/types";

/** Two-tick-wide book: the mid is bid + 1. */
export const book = (t: number, bid: number): MarketEvent => ({
  kind: "book",
  t,
  bids: [[bid, 10]],
  asks: [[bid + 2, 10]],
});
export const trade = (
  t: number,
  price: number,
  qty: number,
  side: 1 | -1 | 0,
): MarketEvent => ({ kind: "trade", t, price, qty, side });
export const timer = (t: number): MarketEvent => ({ kind: "timer", t });

export const num = (
  key: string,
  symbol: string,
  label: string,
  unit: string,
  min: number,
  max: number,
  def: number,
  integer = false,
): ParamSpec => ({
  key,
  symbol,
  label,
  type: integer ? "integer" : "number",
  min,
  max,
  step: integer ? 1 : min < 0 ? 0.05 : min || 0.01,
  default: def,
  unit,
  meaning: label,
  raising: `Raises ${label.toLowerCase()}.`,
});
