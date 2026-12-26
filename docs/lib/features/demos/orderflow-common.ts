// Shared fixtures and helpers for the structural and order-flow demonstrations.
import type { MarketEvent, ParamSpec } from "../../sampling/types";
import type { Params, SequenceDemo, StreamDemo } from "../types";

export type Trade = Extract<MarketEvent, { kind: "trade" }>;
export type BookEvent = Extract<MarketEvent, { kind: "book" }>;

const trade = (
  t: number,
  price: number,
  qty: number,
  side: 1 | -1 | 0,
): MarketEvent => ({ kind: "trade", t, price, qty, side });

/** Prices in ticks. One unknown side and one feed gap. */
export const tape: MarketEvent[] = [
  trade(0, 100, 4, 1),
  trade(100, 101, 2, 1),
  trade(200, 101, 6, -1),
  trade(300, 100, 1, 0),
  trade(400, 102, 3, 1),
  { kind: "gap", t: 1000 },
  trade(1100, 104, 5, -1),
];

const book = (
  t: number,
  bids: [number, number][],
  asks: [number, number][],
): MarketEvent => ({ kind: "book", t, bids, asks });

/** Three-level books; the second move raises both best prices by one tick. */
export const books: MarketEvent[] = [
  book(
    0,
    [
      [100, 8],
      [99, 5],
      [98, 7],
    ],
    [
      [101, 2],
      [102, 6],
      [103, 9],
    ],
  ),
  book(
    100,
    [
      [100, 11],
      [99, 5],
      [98, 7],
    ],
    [
      [101, 2],
      [102, 6],
      [103, 9],
    ],
  ),
  book(
    200,
    [
      [101, 4],
      [100, 11],
      [99, 5],
    ],
    [
      [102, 6],
      [103, 9],
      [104, 3],
    ],
  ),
  { kind: "gap", t: 1000 },
  book(
    1100,
    [
      [103, 5],
      [102, 4],
      [101, 4],
    ],
    [
      [104, 7],
      [105, 2],
      [106, 1],
    ],
  ),
  book(
    1200,
    [
      [103, 3],
      [102, 4],
      [101, 4],
    ],
    [
      [104, 7],
      [105, 2],
      [106, 1],
    ],
  ),
];

/** A book is usable only if both sides exist and it is neither locked nor crossed. */
export const valid = (b: BookEvent) =>
  b.bids.length > 0 && b.asks.length > 0 && b.bids[0][0] < b.asks[0][0];

export const spec = (
  key: string,
  symbol: string,
  label: string,
  min: number,
  max: number,
  step: number,
  def: number,
  unit: string,
  meaning: string,
  raising: string,
): ParamSpec => ({
  key,
  symbol,
  label,
  type: Number.isInteger(step) ? "integer" : "number",
  min,
  max,
  step,
  default: def,
  unit,
  meaning,
  raising,
});

/** Like Output, but tolerant of the optional keys TypeScript infers for unions. */
export type Loose = {
  value: number | null;
  vars: Record<string, number | string | null | undefined>;
};

export function stream<S>(
  id: string,
  title: string,
  params: ParamSpec[],
  init: (p: Params) => S,
  step: (state: S, event: MarketEvent, p: Params) => { state: S } & Loose,
  events: MarketEvent[],
  values: (number | null)[],
  exampleParams: Params = {},
): StreamDemo<S> {
  return {
    kind: "stream",
    id,
    title,
    params,
    init,
    step: step as StreamDemo<S>["step"],
    example: { events, params: exampleParams, values },
  };
}

export function sequence(
  id: string,
  title: string,
  inputLabel: string,
  params: ParamSpec[],
  compute: (
    input: number[],
    params: Params,
  ) => Loose & { series?: (number | null)[] },
  input: number[],
  exampleParams: Params,
  value: number | null,
): SequenceDemo {
  return {
    kind: "sequence",
    id,
    title,
    inputLabel,
    params,
    compute: compute as SequenceDemo["compute"],
    example: { input, params: exampleParams, value },
  };
}
