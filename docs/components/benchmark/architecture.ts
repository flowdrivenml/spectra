// Components for MDX pages: add them to this map.
import type { MDXComponents } from "mdx/types";
import { ComponentAssembly } from "./architecture/assembly";
import { ComparisonMatrix } from "./architecture/matrix";

export const architecture: MDXComponents = {
  ComponentAssembly,
  ComparisonMatrix,
};
