// Components for the canonical data architecture pages: add them to this map.
import type { MDXComponents } from "mdx/types";
import { ExtractionMap, ExtractionTable } from "./canonical/extraction";
import { MemoryLayout } from "./canonical/memory";
import { RepresentationProfiles } from "./canonical/profiles";
import { SemanticPhysical } from "./canonical/separation";

export const canonical: MDXComponents = {
  ExtractionMap,
  ExtractionTable,
  MemoryLayout,
  RepresentationProfiles,
  SemanticPhysical,
};
