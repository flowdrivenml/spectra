// Components for MDX pages: add them to this map.
import type { MDXComponents } from "mdx/types";
import { GpuBreakEven } from "./systems/gpu";
import { OrderBookComparison } from "./systems/order-book";
import { CostScheduling } from "./systems/scheduling";

export const systems: MDXComponents = {
  CostScheduling,
  OrderBookComparison,
  GpuBreakEven,
};
