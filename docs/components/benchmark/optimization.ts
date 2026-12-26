// Components for MDX pages: add them to this map.
import type { MDXComponents } from "mdx/types";
import { BenchmarkExplorer } from "./optimization/explorer";
import { OptimizationLoop } from "./optimization/loop";
import { ParetoExplorer } from "./optimization/pareto";
import { ParameterSpace } from "./optimization/space";

export const optimization: MDXComponents = {
  BenchmarkExplorer,
  OptimizationLoop,
  ParetoExplorer,
  ParameterSpace,
};
