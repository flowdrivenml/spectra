// Helpers for the order-book, absorption, level and geometry demonstrations of
// the support and resistance family. Website demonstration code only.
import type { ParamSpec } from "../../sampling/types";
import type { SpatialDemo } from "../types";

export type Result = ReturnType<SpatialDemo["compute"]>;

export const ID = "support-resistance/";

export const param = (
  key: string,
  symbol: string,
  label: string,
  value: number,
  [min, max, step]: [number, number, number],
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
  default: value,
  unit,
  meaning,
  raising,
});

export const side = (value: number) =>
  param(
    "side",
    "c",
    "Side: -1 below, 1 above",
    value < 0 ? -1 : 1,
    [-1, 1, 2],
    "none",
    "Which side of the reference price is measured.",
    "Switches from the lower to the upper side.",
  );
