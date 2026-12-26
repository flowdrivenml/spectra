// Components for feature pages: add them to this map.
import type { MDXComponents } from "mdx/types";
import { CompositionLab, HistoryLab, ImpactLab } from "./features/lab";
import { FamilyIndex, FeatureCatalogue, FeatureDemo } from "./features/server";

export const features: MDXComponents = {
  FeatureDemo,
  FamilyIndex,
  FeatureCatalogue,
  CompositionLab,
  ImpactLab,
  HistoryLab,
};
