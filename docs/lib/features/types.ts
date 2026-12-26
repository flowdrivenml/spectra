import type { MarketEvent, ParamSpec } from "../sampling/types";

export type Params = Record<string, number>;
type Common = {
  /** "<family>/<slug>" of the page that owns the demonstration. */
  id: string;
  title: string;
  params: ParamSpec[];
};
export type Output = {
  /** null while the value is undefined or not warmed up. */
  value: number | null;
  /** Named intermediate quantities, shown as the substitution. */
  vars: Record<string, number | string | null>;
};
/** Updated event by event, in the given order. step must not mutate state. */
export type StreamDemo<S = unknown> = Common & {
  kind: "stream";
  init(params: Params): S;
  step(state: S, event: MarketEvent, params: Params): { state: S } & Output;
  example: { events: MarketEvent[]; params: Params; values: (number | null)[] };
};
/** One price level of a footprint or book; price is in integer ticks. */
export type Level = {
  price: number;
  buy: number;
  sell: number;
  bid?: number;
  ask?: number;
};
export type Profile = { levels: Level[]; close: number };
export type SpatialDemo = Common & {
  kind: "spatial";
  compute(
    profile: Profile,
    params: Params,
  ): Output & { perLevel?: (number | null)[] };
  example: { profile: Profile; params: Params; value: number | null };
};
/** A short list of numbers or symbol codes that the reader can edit. */
export type SequenceDemo = Common & {
  kind: "sequence";
  inputLabel: string;
  compute(
    input: number[],
    params: Params,
  ): Output & { series?: (number | null)[] };
  example: { input: number[]; params: Params; value: number | null };
};
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Demo = StreamDemo<any> | SpatialDemo | SequenceDemo;
