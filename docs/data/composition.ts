// Relationships between engine components and consumers. The contributions of
// each source come from components.ts.
import type { Target } from "./components";

/** [component, what it needs]. Proposed dependencies, not existing code. */
export const engineDependencies: [Target, Target][] = [
  ["state", "canonical"],
  ["sampling", "canonical"],
  ["sampling", "state"],
  ["features", "state"],
  ["features", "sampling"],
  ["operators", "canonical"],
  ["features", "operators"],
  ["graph", "features"],
  ["execution", "graph"],
  ["storage", "execution"],
  ["verification", "features"],
  ["visualization", "storage"],
  ["interfaces", "execution"],
];

export const consumers = [
  {
    id: "finthesis",
    name: "FinThesis",
    how: "Would call Spectra through stable interfaces.",
  },
  {
    id: "toxicflow",
    name: "Toxicflow",
    how: "Only if its maintainer chooses to.",
  },
  {
    id: "latensia",
    name: "Latensia",
    how: "Possible downstream consumer; not investigated.",
  },
  {
    id: "research",
    name: "External research",
    how: "Through files and libraries.",
  },
  { id: "users", name: "Independent users", how: "No other project required." },
];
