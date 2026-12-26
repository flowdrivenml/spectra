// The component inventory. Edit entries here: the matrix and the architecture
// composition view are both generated from this file. No UI code belongs in it.

export const revisions = {
  finthesis: {
    repo: "flowdrivenml/finthesis",
    commit: "e8e191bbcfffab3726f6df478be170bd51e1e2dc",
  },
  toxicflow: {
    repo: "FaiyazEnayet/toxicflow",
    commit: "19b5ce215bef8d79ea62030a88e53d2729179f1c",
  },
  legacy: { repo: "flowdrivenml/spectra", commit: "39e780f" },
} as const;

export type Origin = keyof typeof revisions | "draft";

export const origins: Record<Origin, string> = {
  finthesis: "FinThesis",
  toxicflow: "Toxicflow",
  legacy: "Legacy Spectra",
  draft: "Design drafts",
};

export const classifications = [
  "Reuse",
  "Extract",
  "Adapt",
  "Reference",
  "Redesign",
  "New development",
  "Remain external",
] as const;

export const maturities = [
  "Implemented and tested",
  "Implemented",
  "Prototype",
  "Legacy",
  "Draft only",
] as const;

/** Components of the proposed Spectra engine. */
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

export const priorities = [
  "First experiment",
  "Foundation",
  "Core engine",
  "Later",
  "Not in Spectra",
] as const;

export const complexities = ["Low", "Moderate", "High"] as const;

/** Decisions of the register that components depend on. */
export const decisions = {
  D001: "Canonical market event representation",
  D002: "Sampling and feature computation separation",
  D003: "Intermediate dataset persistence",
  D004: "Computational graph representation",
  D005: "CPU scheduling architecture",
  D007: "Numerical parity requirements",
  D008: "Visualization engine boundaries",
  D009: "Cross-instrument synchronization",
  D010: "Liquidity provision and withdrawal",
  D011: "Continuous and sampled feature states",
  D012: "Cache invalidation",
  D013: "Feature specification standard",
  D014: "Historical and incremental consistency",
  D015: "Initial benchmark selection",
} as const;

export type Decision = keyof typeof decisions;

/** Site-relative route of a decision in the register. */
export const decisionHref = (id: Decision) =>
  `/decisions/#${id.toLowerCase()}-${decisions[id].toLowerCase().replaceAll(" ", "-")}`;

/** Proposed planning attributes. Qualitative on purpose: no estimates. */
export type Plan = {
  priority: (typeof priorities)[number];
  complexity: (typeof complexities)[number];
  /** Why that complexity class was assigned. */
  why: string;
  verification: string;
  decisions: Decision[];
  /** Pages of this site, as routes without slashes at the ends. */
  docs: string[];
};

export type Component = Plan & {
  name: string;
  origin: Origin;
  category:
    | "Preparation"
    | "State"
    | "Integrity"
    | "Sampling"
    | "Features"
    | "Execution"
    | "Verification"
    | "Visualization"
    | "Research";
  capability: string;
  approach: string;
  classification: (typeof classifications)[number];
  maturity: (typeof maturities)[number];
  /** Omitted when the component stays outside Spectra. */
  target?: Target;
  /** Paths relative to the origin repository. */
  files: string[];
  changes: string;
  depends: string;
  limits: string;
  question: string;
};

const plans: Record<string, Plan> = {
  "Trade and depth normalization pipeline": {
    priority: "Foundation",
    complexity: "High",
    why: "The record core has to be separated from job, registry and publication code.",
    verification: "Same canonical output as FinThesis on shared fixtures.",
    decisions: ["D001"],
    docs: [
      "foundations/finthesis-normalization",
      "foundations/finthesis-crates",
    ],
  },
  "Exchange format decoders": {
    priority: "Foundation",
    complexity: "Moderate",
    why: "The code is self-contained apart from shared error and configuration types.",
    verification:
      "Existing decoder tests plus malformed-input cases per format.",
    decisions: ["D001"],
    docs: ["foundations/finthesis-normalization"],
  },
  "Value normalization": {
    priority: "Foundation",
    complexity: "Low",
    why: "A leaf module that depends only on validation and canonical types.",
    verification:
      "Known-answer cases for decimals, units, sides and timestamps, including rejections.",
    decisions: ["D001"],
    docs: ["foundations/finthesis-normalization"],
  },
  "Canonical market types": {
    priority: "Foundation",
    complexity: "High",
    why: "Every later stage depends on the representation, so a change spreads everywhere.",
    verification: "Lossless round trip from both source representations.",
    decisions: ["D001"],
    docs: [
      "foundations/finthesis-conversion-and-state",
      "proposal/architecture",
    ],
  },
  "K-way merge core": {
    priority: "Foundation",
    complexity: "Low",
    why: "Already a separate crate with one dependency.",
    verification:
      "Existing tests, plus determinism under ties and file splits.",
    decisions: ["D009"],
    docs: ["foundations/finthesis-merge"],
  },
  "Merge execution and publication": {
    priority: "Later",
    complexity: "High",
    why: "Execution is tied to prepared FinThesis jobs and publication.",
    verification:
      "Identical merged order against FinThesis on the same inputs.",
    decisions: ["D003", "D009"],
    docs: ["foundations/finthesis-merge"],
  },
  "Sequence and book segment tracking": {
    priority: "Foundation",
    complexity: "Moderate",
    why: "The logic exists, but validity must become visible to features.",
    verification:
      "Gap, overlap and resnapshot fixtures; differential test against a second book.",
    decisions: ["D001", "D014"],
    docs: [
      "foundations/finthesis-integrity",
      "foundations/toxicflow-state-and-causality",
    ],
  },
  "L2 book stores": {
    priority: "Foundation",
    complexity: "Moderate",
    why: "Storage is separate, but a store must be chosen by measurement and packaged.",
    verification: "Differential tests between stores on identical updates.",
    decisions: ["D001"],
    docs: ["foundations/finthesis-crates", "features/structural-data"],
  },
  "Exact numerical decoders": {
    priority: "Foundation",
    complexity: "Low",
    why: "Small functions that need little beyond packaging.",
    verification:
      "Round-trip and overflow cases; scale carried with every value.",
    decisions: ["D001", "D007"],
    docs: ["foundations/finthesis-crates"],
  },
  "Integrity policy and validation": {
    priority: "Foundation",
    complexity: "High",
    why: "Job-level accounting has to become validity of event intervals.",
    verification: "Injected faults must mark exactly the affected intervals.",
    decisions: ["D001", "D014"],
    docs: ["foundations/finthesis-integrity"],
  },
  "Historical quote conversion": {
    priority: "Later",
    complexity: "High",
    why: "It combines ordering, reference availability and freshness rules.",
    verification: "As-of fixtures showing that no later reference is used.",
    decisions: ["D009"],
    docs: ["foundations/finthesis-conversion-and-state"],
  },
  "Recording cleaning": {
    priority: "Not in Spectra",
    complexity: "Low",
    why: "No integration: it stays in FinThesis.",
    verification: "None in Spectra; its output is validated like any input.",
    decisions: [],
    docs: ["foundations/finthesis"],
  },
  "Acquisition, catalogue and research tooling": {
    priority: "Not in Spectra",
    complexity: "Low",
    why: "No integration: only a calling interface is needed.",
    verification: "None in Spectra.",
    decisions: [],
    docs: ["proposal/vision-and-scope"],
  },
  "Threshold and imbalance bars": {
    priority: "Core engine",
    complexity: "High",
    why: "A new clock interface must cover adaptive thresholds, partial events and gaps.",
    verification:
      "Hand-checked boundaries, prefix invariance and batch against incremental parity.",
    decisions: ["D002", "D013", "D014"],
    docs: ["features/sampling", "features/sampling/imbalance-bars"],
  },
  "Footprint, ladder and cross-market values": {
    priority: "Later",
    complexity: "Moderate",
    why: "The values are simple, but dynamic price grids and sparse output are a new design.",
    verification:
      "Existing tests kept as fixtures; conservation of traded volume.",
    decisions: ["D011", "D013"],
    docs: ["features/spatial"],
  },
  "Liquidity transitions": {
    priority: "Later",
    complexity: "High",
    why: "The definition itself is unsettled.",
    verification: "A reviewed definition first, then hand-checked cases.",
    decisions: ["D010"],
    docs: ["features/liquidity-and-impact", "features/structural-data"],
  },
  "Arrival intensity": {
    priority: "Core engine",
    complexity: "Low",
    why: "One recursive state with a known closed form.",
    verification:
      "Comparison with a direct computation; reset and warm-up cases.",
    decisions: ["D011", "D014"],
    docs: ["features/statistical-operators"],
  },
  "VPIN and volume buckets": {
    priority: "First experiment",
    complexity: "Moderate",
    why: "Splitting and rounding rules must match the reference bit for bit.",
    verification:
      "Exact parity with the pinned reference on identical input; prefix invariance for causal forms.",
    decisions: ["D007", "D013", "D015"],
    docs: ["features/toxicity/vpin", "execution/benchmarking"],
  },
  "Order flow imbalance and touch features": {
    priority: "Core engine",
    complexity: "Low",
    why: "Each update needs one previous quote; the care is in gap rules.",
    verification:
      "Hand-computed tables and outage fixtures; parity under the same segment convention.",
    decisions: ["D007", "D013"],
    docs: ["features/order-flow/order-flow-imbalance"],
  },
  "Kyle's lambda from rolling sufficient statistics": {
    priority: "First experiment",
    complexity: "Moderate",
    why: "Add-and-subtract sums depend on operation order and need guards.",
    verification:
      "Exact parity with the pinned reference; comparison with a direct per-window fit.",
    decisions: ["D007", "D015"],
    docs: ["features/liquidity-and-impact", "execution/benchmarking"],
  },
  "Book synchronization state machine": {
    priority: "Foundation",
    complexity: "High",
    why: "Recovery semantics must be reconciled with the FinThesis segment tracking.",
    verification:
      "Differential tests against an independent book under injected faults.",
    decisions: ["D001", "D014"],
    docs: ["foundations/toxicflow-state-and-causality"],
  },
  "Typed replay with validity and lineage": {
    priority: "Later",
    complexity: "Moderate",
    why: "The idea is clear, but full lineage is costly at high volume.",
    verification:
      "Replay digests identical across runs; no lineage to a later event.",
    decisions: ["D014"],
    docs: ["foundations/toxicflow-state-and-causality"],
  },
  "Oracle book and fault injection": {
    priority: "Foundation",
    complexity: "Moderate",
    why: "New code is needed and must not share the logic it checks.",
    verification:
      "Seeded and reproducible faults; disagreements reported with the event position.",
    decisions: ["D014"],
    docs: ["foundations/toxicflow-verification", "execution/consistency"],
  },
  "Evidence manifests": {
    priority: "First experiment",
    complexity: "Low",
    why: "Hashes and parameters recorded next to each result.",
    verification:
      "Rehash every input and output and compare with the manifest.",
    decisions: ["D003", "D012", "D015"],
    docs: ["foundations/toxicflow-verification", "execution/benchmarking"],
  },
  "Parameter grid workload (e5)": {
    priority: "First experiment",
    complexity: "Low",
    why: "The grid and runner exist; the work is obtaining a new recording and recording its identity.",
    verification:
      "Two reference runs agree, then exact parity of the optimized run on identical input.",
    decisions: ["D007", "D015"],
    docs: ["execution/benchmarking", "foundations/toxicflow-verification"],
  },
  "Research protocols, models and findings": {
    priority: "Not in Spectra",
    complexity: "Low",
    why: "No integration: it stays in Toxicflow.",
    verification: "None in Spectra.",
    decisions: [],
    docs: ["foundations/toxicflow-verification"],
  },
  "Parse, state, synthesis layering": {
    priority: "Core engine",
    complexity: "High",
    why: "Only the idea carries over; the dependency model is new.",
    verification: "The sequential plan is the reference for every other plan.",
    decisions: ["D004"],
    docs: ["foundations/legacy", "execution/computational-graph"],
  },
  "Price-level and cross-exchange aggregation features": {
    priority: "Later",
    complexity: "High",
    why: "Each feature needs a definition and cross-exchange alignment before code.",
    verification:
      "A specification with hand-checked examples for each feature.",
    decisions: ["D009", "D013"],
    docs: ["foundations/legacy", "features/spatial"],
  },
  "Generalized market clocks and continuous states": {
    priority: "Core engine",
    complexity: "High",
    why: "There is no implementation, and several formulas still need review.",
    verification:
      "Per clock: hand-checked example, prefix invariance and batch-size invariance.",
    decisions: ["D002", "D011", "D013"],
    docs: ["features/sampling", "features/sampling/custom-rules"],
  },
  "Planner, scheduler and shared intermediates": {
    priority: "First experiment",
    complexity: "High",
    why: "Deduplication, scheduling and memory limits interact; the first experiment needs only sharing.",
    verification: "Identical results from every plan and worker count.",
    decisions: ["D004", "D005", "D012"],
    docs: ["execution/computational-graph", "execution/parameter-sweeps"],
  },
  "Python bindings and interchange": {
    priority: "Later",
    complexity: "Moderate",
    why: "File interchange is simple; a stable public API is not.",
    verification:
      "The same results from Python as from Rust; schema compatibility tests.",
    decisions: ["D001"],
    docs: ["proposal/architecture"],
  },
  "Replay and market views": {
    priority: "Later",
    complexity: "High",
    why: "Everything is new and depends on replayable state.",
    verification:
      "Displayed values equal engine output at every replay position.",
    decisions: ["D008"],
    docs: ["visualization", "visualization/replay"],
  },
};

const c = (component: Omit<Component, keyof Plan>): Component => ({
  ...component,
  ...plans[component.name],
});

export const components: Component[] = [
  c({
    name: "Trade and depth normalization pipeline",
    origin: "finthesis",
    category: "Preparation",
    capability:
      "Profile-driven decoding, mapping, reconciliation and publication of canonical trade and depth streams.",
    approach:
      "Separate the per-record core from job, registry and progress code.",
    classification: "Extract",
    maturity: "Implemented and tested",
    target: "canonical",
    files: ["engine/src/lab/normalize", "engine/tests/historical/normalize"],
    changes:
      "A library boundary that accepts a profile and a byte source, without Forge jobs.",
    depends: "Shared historical configuration, errors, formats, persistence.",
    limits:
      "Batch oriented. About 30,000 lines, much of it orchestration and publication.",
    question:
      "Which publication evidence is part of the engine and which belongs to FinThesis?",
  }),
  c({
    name: "Exchange format decoders",
    origin: "finthesis",
    category: "Preparation",
    capability:
      "CSV, JSON Lines and XLSX decoding; plain, gzip, zip and tar.gz containers; snapshot and relative depth processing.",
    approach: "Move with the normalization core.",
    classification: "Extract",
    maturity: "Implemented and tested",
    target: "canonical",
    files: ["engine/src/shared/formats", "engine/src/shared/io"],
    changes:
      "Replace the shared error type and historical configuration references.",
    depends: "Validation, normalization helpers, canonical types.",
    limits: "Coverage is per registered profile, not per exchange.",
    question: "Are profiles versioned with Spectra or supplied by the caller?",
  }),
  c({
    name: "Value normalization",
    origin: "finthesis",
    category: "Preparation",
    capability:
      "Exact decimal, quantity unit, trade side and timestamp interpretation.",
    approach: "Move as a small leaf module.",
    classification: "Extract",
    maturity: "Implemented",
    target: "canonical",
    files: ["engine/src/shared/normalization"],
    changes: "Own error type.",
    depends: "Validation and canonical types only.",
    limits:
      "Decimal based; not the integer representation a compute core wants.",
    question: "Where does decimal become fixed-point integer?",
  }),
  c({
    name: "Canonical market types",
    origin: "finthesis",
    category: "Preparation",
    capability:
      "Event envelope, Trade, L2LevelUpdate, sequence metadata and instrument specification.",
    approach: "Start from these and review field by field under decision D001.",
    classification: "Adapt",
    maturity: "Implemented and tested",
    target: "canonical",
    files: [
      "engine/src/shared/domain/canonical",
      "engine/src/shared/domain/instrument",
    ],
    changes:
      "Reconsider the closed Exchange enum (five venues) and per-event String fields.",
    depends: "rust_decimal, errors.",
    limits: "Shaped for publication, not for columnar kernels.",
    question: "One row type, or columnar batches with shared stream metadata?",
  }),
  c({
    name: "K-way merge core",
    origin: "finthesis",
    category: "Preparation",
    capability:
      "Deterministic heap merge with a key of timestamp, stream rank, task rank and event ordinal; Pending is distinct from end of stream.",
    approach: "Reuse: it is already its own crate with one dependency.",
    classification: "Reuse",
    maturity: "Implemented and tested",
    target: "canonical",
    files: ["engine/src/shared/merge", "engine/tests/shared/merge/main.rs"],
    changes: "Publishable crate name and versioning.",
    depends: "thiserror.",
    limits:
      "Orders known heads. A lateness rule for live sources is not defined.",
    question: "What bounds the wait on a silent source in incremental use?",
  }),
  c({
    name: "Merge execution and publication",
    origin: "finthesis",
    category: "Preparation",
    capability:
      "Partitioned, memory-admitted merge of normalized files with causal and chronological layouts and provenance.",
    approach:
      "Adapt the materialization and layout; leave recipes and registry binding.",
    classification: "Adapt",
    maturity: "Implemented and tested",
    target: "canonical",
    files: ["engine/src/lab/merge", "engine/tests/historical/merge"],
    changes: "Accept explicit inputs instead of a prepared FinThesis job.",
    depends: "Merge core, Parquet persistence, historical configuration.",
    limits: "No configurable spill directory or merge fan-in.",
    question: "Should Spectra merge on the fly instead of materializing?",
  }),
  c({
    name: "Sequence and book segment tracking",
    origin: "finthesis",
    category: "State",
    capability:
      "Consecutive, ranged and unsequenced policies; snapshot initialization; segment boundaries; book store.",
    approach: "Extract as the validity contract of the state layer.",
    classification: "Extract",
    maturity: "Implemented and tested",
    target: "state",
    files: [
      "engine/src/shared/domain/book",
      "engine/tests/shared/contracts/book",
    ],
    changes: "Expose validity to features, not only to the writer.",
    depends: "Errors, integrity categories.",
    limits: "Recovers only through a new snapshot.",
    question: "How does this relate to the Toxicflow BookSync machine?",
  }),
  c({
    name: "L2 book stores",
    origin: "finthesis",
    category: "State",
    capability:
      "Dense, sorted-vector and B-tree books over exact integer price units.",
    approach: "Reuse behind the state layer and choose by benchmark.",
    classification: "Reuse",
    maturity: "Implemented and tested",
    target: "state",
    files: ["engine/src/research/books", "engine/src/research/depth"],
    changes: "Publishable crates; decide how the SDK traits come along.",
    depends: "finthesis-depth and finthesis-sdk only.",
    limits: "Storage only: no synchronization or integrity policy.",
    question: "Which store suits historical replay of deep books?",
  }),
  c({
    name: "Exact numerical decoders",
    origin: "finthesis",
    category: "Preparation",
    capability: "Decimal and fixed-point decoding without floating point.",
    approach: "Reuse.",
    classification: "Reuse",
    maturity: "Implemented",
    target: "canonical",
    files: ["engine/src/research/numerical"],
    changes: "Little beyond packaging.",
    depends: "finthesis-sdk, rust_decimal.",
    limits: "Scale lives outside the integer and must travel with it.",
    question: "Is scale stored per stream or per column?",
  }),
  c({
    name: "Integrity policy and validation",
    origin: "finthesis",
    category: "Integrity",
    capability:
      "Fail or degrade rules with windows and limits, timestamp regression policies, record validation.",
    approach:
      "Extract the policy model; attach its outcomes to event ranges features can read.",
    classification: "Adapt",
    maturity: "Implemented and tested",
    target: "state",
    files: [
      "engine/src/shared/historical/integrity.rs",
      "engine/src/shared/historical/policies.rs",
      "engine/src/shared/validation",
    ],
    changes: "Turn job-level accounting into per-interval validity.",
    depends: "Historical configuration.",
    limits: "Judges ingestion, not whether a derived window is research-valid.",
    question:
      "What is the common validity type across preparation and features?",
  }),
  c({
    name: "Historical quote conversion",
    origin: "finthesis",
    category: "Preparation",
    capability:
      "As-of valuation of trades and depth in a target quote currency, up to four legs, with freshness limits and evidence.",
    approach: "Adapt the evaluation graph and reference state.",
    classification: "Adapt",
    maturity: "Implemented and tested",
    target: "canonical",
    files: [
      "engine/src/shared/conversion",
      "engine/src/lab/convert",
      "engine/src/research/conversion",
    ],
    changes: "Offer it as an optional operator over ordered events.",
    depends: "Merge ordering, reference trade streams.",
    limits: "Currency valuation only; it does not change representation.",
    question: "Is conversion a preparation stage or a graph node?",
  }),
  c({
    name: "Recording cleaning",
    origin: "finthesis",
    category: "Preparation",
    capability:
      "Turns arbitrary supported files into one standard file for normalization.",
    approach: "Leave in FinThesis, which owns acquisition and file intake.",
    classification: "Remain external",
    maturity: "Implemented",
    files: ["engine/src/lab/clean"],
    changes: "None.",
    depends: "Optional decoders (DBN, Arrow IPC, XLSX).",
    limits: "An interactive intake step, not a compute stage.",
    question: "Would users without FinThesis need it?",
  }),
  c({
    name: "Acquisition, catalogue and research tooling",
    origin: "finthesis",
    category: "Research",
    capability:
      "Downloads, discovery, archive and instrument catalogues, recipes, Studio, notebooks and orchestration.",
    approach: "Stays in FinThesis, which would call Spectra.",
    classification: "Remain external",
    maturity: "Implemented",
    files: ["engine/src/research/connectivity"],
    changes: "None in Spectra.",
    depends: "FinThesis itself.",
    limits: "Out of scope by design.",
    question: "What is the stable interface FinThesis calls?",
  }),
  c({
    name: "Threshold and imbalance bars",
    origin: "finthesis",
    category: "Sampling",
    capability:
      "Tick, volume, notional, time and three imbalance samplings with fixed thresholds in exact integers.",
    approach: "Redesign around a general market-clock and boundary interface.",
    classification: "Redesign",
    maturity: "Prototype",
    target: "sampling",
    files: [
      "engine/src/research/spectra/src/lib.rs",
      "engine/src/research/spectra/tests/features.rs",
    ],
    changes:
      "Adaptive thresholds, partial-event policy, gap behaviour, batch execution.",
    depends: "finthesis-conversion (causal), depth, numerical, sdk, trades.",
    limits: "Fixed thresholds; the crossing trade stays whole.",
    question: "Which sampling definitions are canonical?",
  }),
  c({
    name: "Footprint, ladder and cross-market values",
    origin: "finthesis",
    category: "Features",
    capability:
      "Fixed-size footprint and depth ladder; difference between two selected markets.",
    approach: "Keep the tests as fixtures; rewrite over dynamic price grids.",
    classification: "Redesign",
    maturity: "Prototype",
    target: "features",
    files: ["engine/src/research/spectra/src/spatial.rs"],
    changes: "Coordinate systems, configurable binning, sparse output.",
    depends: "Same crate as the bars.",
    limits: "Compile-time level counts.",
    question: "Dense or sparse as the default spatial representation?",
  }),
  c({
    name: "Liquidity transitions",
    origin: "finthesis",
    category: "Features",
    capability:
      "Per-level change between snapshots adjusted for traded quantity.",
    approach: "Do not carry over until the formula is settled (decision D010).",
    classification: "Redesign",
    maturity: "Prototype",
    target: "features",
    files: ["engine/src/research/spectra/src/spatial.rs"],
    changes:
      "Define provision and withdrawal proxies and their sign convention first.",
    depends: "Aligned snapshots and trades.",
    limits: "Uses the draft formula this proposal flags as suspect.",
    question: "D010: what exactly is being measured?",
  }),
  c({
    name: "Arrival intensity",
    origin: "finthesis",
    category: "Features",
    capability:
      "Exponentially weighted arrival rate with a warm-up of five half-lives.",
    approach: "Adapt as the first continuous operator.",
    classification: "Adapt",
    maturity: "Prototype",
    target: "operators",
    files: ["engine/src/research/spectra/src/intensity.rs"],
    changes: "Checkpoint, reset and validity behaviour.",
    depends: "None beyond the crate.",
    limits: "One operator, one parameterisation.",
    question: "What is the common continuous-state interface?",
  }),
  c({
    name: "VPIN and volume buckets",
    origin: "toxicflow",
    category: "Features",
    capability:
      "Exact-volume buckets with proportional splitting, rolling VPIN, and a live variant with a frozen bucket size.",
    approach: "Independent reference for a Spectra implementation.",
    classification: "Reference",
    maturity: "Implemented and tested",
    target: "features",
    files: ["src/metrics.rs", "tests/stage3_toxicflow_1.rs"],
    changes: "Spectra writes its own; parity is checked against this.",
    depends: "f64 trade records.",
    limits:
      "The batch bucket size uses the whole session total, which is not causal; the live form avoids this.",
    question: "Which calibration rule does Spectra adopt for bucket size?",
  }),
  c({
    name: "Order flow imbalance and touch features",
    origin: "toxicflow",
    category: "Features",
    capability:
      "Per-event Cont, Kukanov and Stoikov OFI, gap-aware bars, touch depth, spread, imbalance and microprice displacement.",
    approach: "Reference for definitions and gap behaviour.",
    classification: "Reference",
    maturity: "Implemented and tested",
    target: "features",
    files: ["src/metrics.rs"],
    changes: "Express as operators with explicit validity.",
    depends: "Segmented top-of-book quotes.",
    limits: "Level one only.",
    question: "How are multi-level variants specified?",
  }),
  c({
    name: "Kyle's lambda from rolling sufficient statistics",
    origin: "toxicflow",
    category: "Features",
    capability:
      "Rolling OLS slope and R² that restarts at feed gaps, with minimum-count and variance guards.",
    approach:
      "Reference; the sufficient statistics are a natural shared operator.",
    classification: "Reference",
    maturity: "Implemented and tested",
    target: "operators",
    files: ["src/metrics.rs"],
    changes: "Generalize rolling moments across features.",
    depends: "Flow bars with gap markers.",
    limits: "Sliding subtraction needs a precision policy on long histories.",
    question: "When are sums rebuilt to bound drift?",
  }),
  c({
    name: "Book synchronization state machine",
    origin: "toxicflow",
    category: "State",
    capability:
      "Binance diff-depth synchronization with transactional snapshot merge, integer ticks and rejection of invalid input.",
    approach: "Reference for the live path and for recovery semantics.",
    classification: "Reference",
    maturity: "Implemented and tested",
    target: "state",
    files: ["src/booksync.rs", "src/orderbook.rs"],
    changes: "Compare with FinThesis segment tracking and agree one contract.",
    depends: "Binance wire format.",
    limits: "One venue protocol.",
    question: "Which behaviours are venue specific and which general?",
  }),
  c({
    name: "Typed replay with validity and lineage",
    origin: "toxicflow",
    category: "Integrity",
    capability:
      "Replay that emits nothing while invalid, records resync intervals and attaches to each feature the events it used.",
    approach: "Reference for how validity and availability reach consumers.",
    classification: "Reference",
    maturity: "Implemented and tested",
    target: "verification",
    files: ["src/replay.rs", "tests/replay_test.rs"],
    changes: "Decide how much lineage a high-volume engine can afford.",
    depends: "Journal records.",
    limits: "Designed for auditability over throughput.",
    question: "Lineage per value, per batch or on demand?",
  }),
  c({
    name: "Oracle book and fault injection",
    origin: "toxicflow",
    category: "Verification",
    capability:
      "A differently structured second book for differential tests; seeded drop, duplicate, delay and crossing faults.",
    approach: "Adopt the method, with new code.",
    classification: "Reference",
    maturity: "Implemented and tested",
    target: "verification",
    files: [
      "src/oracle.rs",
      "src/fault_injection.rs",
      "tests/property_book.rs",
      "tests/fault_injection.rs",
    ],
    changes: "Generalize beyond one venue.",
    depends: "Seeded generators.",
    limits: "Tied to the Toxicflow event types.",
    question: "Could the two projects share fixtures?",
  }),
  c({
    name: "Evidence manifests",
    origin: "toxicflow",
    category: "Verification",
    capability:
      "Versioned manifests pinning inputs, code, parameters, output hashes and expected numbers.",
    approach:
      "Reference for reproducible benchmarks and intermediate identity.",
    classification: "Reference",
    maturity: "Implemented",
    target: "storage",
    files: ["src/evidence.rs", "experiments/evidence"],
    changes: "Compare with FinThesis publication manifests.",
    depends: "Recorded inputs, which most archived experiments lack.",
    limits: "Per experiment, not per intermediate.",
    question: "What identifies a reusable intermediate?",
  }),
  c({
    name: "Parameter grid workload (e5)",
    origin: "toxicflow",
    category: "Execution",
    capability:
      "Fifteen preregistered configurations over ten sessions, with negative controls.",
    approach: "Use as a reference benchmark for shared intermediates.",
    classification: "Reference",
    maturity: "Implemented",
    target: "graph",
    files: [
      "src/robustness.rs",
      "examples/e5_robustness.rs",
      "experiments/e5/grid.json",
    ],
    changes:
      "None to the study. A benchmark runs a copy of the grid on a new recording.",
    depends: "Recorded sessions; the original ones are not in the repository.",
    limits: "Small grid; not representative of large sweeps.",
    question: "Which environment is the agreed parity reference?",
  }),
  c({
    name: "Research protocols, models and findings",
    origin: "toxicflow",
    category: "Research",
    capability:
      "Walk-forward evaluation, hazard and event-time studies, direction confirmation, price response analysis, demo strategy, dashboard.",
    approach: "Stays in Toxicflow.",
    classification: "Remain external",
    maturity: "Implemented and tested",
    files: [
      "src/predict.rs",
      "src/speed.rs",
      "src/direction.rs",
      "src/hazard.rs",
      "src/strategy.rs",
    ],
    changes: "None.",
    depends: "Frozen protocols and datasets.",
    limits: "Not engine concerns.",
    question: "None proposed.",
  }),
  c({
    name: "Parse, state, synthesis layering",
    origin: "legacy",
    category: "Execution",
    capability:
      "Exchange lookups, per-stream flow processors and cross-exchange synthesis.",
    approach: "Keep the separation; write new Rust.",
    classification: "Redesign",
    maturity: "Legacy",
    target: "graph",
    files: [
      "legacy/python-v1/StreamEngineBase/lookups.py",
      "legacy/python-v1/StreamEngineBase/flow.py",
      "legacy/python-v1/StreamEngineBase/synthesis.py",
    ],
    changes: "Declared dependencies in place of hand-wired objects.",
    depends: "pandas.",
    limits: "No tests of the processors; fixed one-minute output.",
    question: "Which configurations from it are still wanted?",
  }),
  c({
    name: "Price-level and cross-exchange aggregation features",
    origin: "legacy",
    category: "Features",
    capability:
      "Level buckets, volume profiles, merged multi-exchange books and trades, options open interest by strike distance and expiry.",
    approach: "Use as a feature checklist.",
    classification: "Reference",
    maturity: "Legacy",
    target: "features",
    files: ["legacy/python-v1/StreamEngine/synthHub.py"],
    changes: "Specify each before implementing.",
    depends: "Aligned per-second frames.",
    limits: "Removed and reinforced liquidity are net-change proxies.",
    question: "Which of these belong in a first release?",
  }),
  c({
    name: "Generalized market clocks and continuous states",
    origin: "draft",
    category: "Sampling",
    capability:
      "Proposals for flexible sampling, continuous state shapes, spatial and structural representations.",
    approach: "Turn into reviewed specifications.",
    classification: "New development",
    maturity: "Draft only",
    target: "sampling",
    files: [],
    changes: "Everything: there is no implementation.",
    depends: "Decisions D002 and D011.",
    limits: "Exploratory; some formulas need correction.",
    question: "What is the smallest useful set?",
  }),
  c({
    name: "Planner, scheduler and shared intermediates",
    origin: "draft",
    category: "Execution",
    capability:
      "Designs for two-pass execution, bounded queues, memory estimates and greedy shard assignment.",
    approach: "Build new and test the assumptions by benchmark.",
    classification: "New development",
    maturity: "Draft only",
    target: "execution",
    files: [],
    changes: "Everything: there is no implementation.",
    depends: "Operator interface, storage identity.",
    limits: "No measurements yet.",
    question: "Which bottleneck is measured first?",
  }),
  c({
    name: "Python bindings and interchange",
    origin: "draft",
    category: "Execution",
    capability: "A packaging strategy draft for Rust with Python access.",
    approach:
      "Arrow and Parquet first, bindings where measured overhead justifies them.",
    classification: "New development",
    maturity: "Draft only",
    target: "interfaces",
    files: [],
    changes: "Design the public API.",
    depends: "Stable schemas.",
    limits: "No implementation.",
    question: "Which calls must be in-process?",
  }),
  c({
    name: "Replay and market views",
    origin: "draft",
    category: "Visualization",
    capability:
      "Concepts for footprint, ladder, liquidity history and synchronized replay views.",
    approach: "Build after the computation contracts exist.",
    classification: "New development",
    maturity: "Draft only",
    target: "visualization",
    files: [],
    changes: "Everything.",
    depends: "Replayable state and features.",
    limits: "This website's demos are illustrations, not the engine.",
    question: "Native or web rendering first?",
  }),
];

/** Permanent link to a file in the reviewed revision of its repository. */
export function sourceUrl(origin: Origin, path: string) {
  if (origin === "draft") return undefined;
  const { repo, commit } = revisions[origin];
  const kind = /\.[a-z]+$/.test(path) ? "blob" : "tree";
  return `https://github.com/${repo}/${kind}/${commit}/${path}`;
}

/** Components that feed the engine, and those that stay where they are. */
export const counts = {
  total: components.length,
  contributing: components.filter((c) => c.target).length,
  external: components.filter((c) => !c.target).length,
};
