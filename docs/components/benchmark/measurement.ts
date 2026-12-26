// Components for MDX pages: add them to this map.
import type { MDXComponents } from "mdx/types";
import { AmdahlChart } from "./measurement/amdahl";
import { LatencyChart } from "./measurement/latency";
import { BenchmarkLevels } from "./measurement/levels";
import { QueueChart } from "./measurement/queue";

export const measurement: MDXComponents = {
  AmdahlChart,
  BenchmarkLevels,
  LatencyChart,
  QueueChart,
};
