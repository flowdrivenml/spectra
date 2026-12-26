// The engine's components and what each needs. Proposed dependencies, except
// where a component is marked implemented.

export const targets = {
  canonical: "Canonical data layer",
  state: "State layer",
  sampling: "Sampling engine",
  features: "Structural features",
  operators: "Mathematical operators",
  graph: "Computational graph",
  execution: "Execution engine",
  storage: "Intermediate storage",
  verification: "Verification infrastructure",
  visualization: "Visualization engine",
  interfaces: "Rust and Python interfaces",
} as const;
export type Target = keyof typeof targets;

/** Components with code in this repository today. */
export const built: Partial<Record<Target, string>> = {
  canonical: "normalization, merge and conversion",
};

/** [component, what it needs]. */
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
