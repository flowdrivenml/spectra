// Components for the data, memory and hardware pages of Performance Engineering.
import type { MDXComponents } from "mdx/types";
import { CacheLines } from "./performance/cache-lines";
import { MemoryBudget } from "./performance/memory-budget";

export const performanceData: MDXComponents = { CacheLines, MemoryBudget };
