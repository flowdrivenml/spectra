// What Spectra proposes to inherit from FinThesis, component by component.
// Paths are relative to each repository at the revision below. No UI code here.

export const reviewed = {
  finthesis: "e8e191bbcfffab3726f6df478be170bd51e1e2dc",
  latensia: "ad9c7cb557e45a7d5a4c9879b6150026397d7c8e",
} as const;

export const categories = [
  "Extract directly",
  "Extract with minimal modifications",
  "Generalize",
  "Redesign around existing algorithms",
  "Reuse tests and mathematical contracts",
  "Reference implementation",
  "Remain in FinThesis",
  "Remain in Latensia",
] as const;

/** Stages of the proposed architecture, drawn by the migration diagram. */
export const stages = {
  contracts: "Semantic contracts",
  numeric: "Numerical decoding",
  parsing: "Parsing",
  normalization: "Normalization",
  conversion: "Financial conversion",
  integrity: "Integrity validation",
  merge: "Event merging",
  state: "Market state and books",
  features: "Sampling and features",
  execution: "Execution and configuration",
  interfaces: "Standalone interface",
  outside: "Stays outside Spectra",
} as const;

export type Stage = keyof typeof stages;

/** [from, to] data flow of the proposed architecture. */
export const flow: [Stage, Stage][] = [
  ["contracts", "parsing"],
  ["numeric", "parsing"],
  ["parsing", "normalization"],
  ["conversion", "normalization"],
  ["normalization", "integrity"],
  ["integrity", "merge"],
  ["merge", "state"],
  ["state", "features"],
  ["features", "execution"],
  ["execution", "interfaces"],
  ["outside", "parsing"],
];

export type Extraction = {
  id: string;
  name: string;
  category: (typeof categories)[number];
  stage: Stage;
  /** Where Spectra stands today. */
  state: "Copied into Spectra" | "Not copied" | "Not to be copied";
  paths: string[];
  responsibility: string;
  implementation: string;
  dependencies: string;
  guarantees: string;
  tests: string;
  reusability: string;
  changes: string;
  destination: string;
  open: string;
};

const R = "engine/src/research";
const S = "engine/src/shared";

export const extractions: Extraction[] = [
  {
    id: "numerical",
    name: "Exact numerical decoders",
    category: "Extract with minimal modifications",
    stage: "numeric",
    state: "Not copied",
    paths: [
      `${R}/numerical/src/lib.rs`,
      `${R}/numerical/src/parts.rs`,
      `${R}/sdk/src/numerical.rs`,
    ],
    responsibility:
      "Decode one numeric field into a representation the caller chose.",
    implementation:
      "DecodeNumber and DecodeExponent traits with DecimalDecoder, FixedPointDecoder (i64 units at a scale up to 28) and IntegerTickDecoder (i64 ticks of a validated quantum).",
    dependencies: "finthesis-sdk, rust_decimal, thiserror.",
    guarantees:
      "Exact or rejected: no rounding. Checked i128 coefficient arithmetic, inexact values and overflow are errors, negative values are refused for non-negative fields, decoder settings are not mutated.",
    tests: `No unit tests in the crate. ${R}/numerical/benches/decode.rs asserts results while measuring; ${R}/depth/tests/representations.rs and ${R}/parsing/trades/tests/normalize.rs exercise the decoders.`,
    reusability: "High. Self-contained and free of exchange or storage code.",
    changes:
      "Add dedicated unit and property tests. Decide whether FixedPoint and TickIndex should carry their context in the type, and whether widths other than i64 are needed.",
    destination:
      "A numeric module of the spectra crate, traits in the contracts module.",
    open: "Context-carrying types against bare units; i32 and i128 outputs; binary formats other than a scaled i64 mantissa.",
  },
  {
    id: "historical-decimal",
    name: "Historical Decimal normalization",
    category: "Generalize",
    stage: "normalization",
    state: "Copied into Spectra",
    paths: [
      `${S}/normalization/decimal.rs`,
      `${S}/normalization/quantity.rs`,
      `${S}/normalization/timestamp.rs`,
      `${S}/normalization/side.rs`,
    ],
    responsibility:
      "Interpret text fields of archived records: decimals, timestamps, aggressor side and quantity denominations.",
    implementation:
      "rust_decimal parsing without rounding, timestamp encodings to i64 nanoseconds, and base, quote and contract quantities computed for linear and inverse instruments.",
    dependencies: "rust_decimal, chrono, canonical types, shared errors.",
    guarantees:
      "Inputs that would be rounded on parse are rejected. Overflow is an error. A quantity obtained by division (quote to base, inverse contracts) is subject to rust_decimal rounding.",
    tests: `Unit tests inside each file; ${"engine/tests/historical/normalize/"} covers the pipeline.`,
    reusability: "Good for archives. Fixed to Decimal and owned records.",
    changes:
      "Parameterize the output representation. State a rounding policy for division, or refuse inexact quotients as the research converter does.",
    destination: "Exists as src/normalize/schema/.",
    open: "One denomination-conversion rule for the historical and research paths.",
  },
  {
    id: "historical-canonical",
    name: "Historical canonical events",
    category: "Generalize",
    stage: "contracts",
    state: "Copied into Spectra",
    paths: [
      `${S}/domain/canonical/numeric.rs`,
      `${S}/domain/canonical/trade.rs`,
      `${S}/domain/canonical/l2.rs`,
      `${S}/domain/canonical/depth.rs`,
      `${S}/domain/canonical/envelope.rs`,
      `${S}/domain/canonical/enums.rs`,
      `${S}/domain/canonical/event.rs`,
    ],
    responsibility:
      "The records published to Parquet by historical normalization.",
    implementation:
      "Price and Quantity are aliases of rust_decimal::Decimal, TimestampNs of i64. Each event carries an envelope with exchange, instrument id and owned symbol and stream strings.",
    dependencies: "rust_decimal, serde.",
    guarantees:
      "Missing and zero quantities are distinct. Depth source operations include bounded observation. Message boundaries are kept as separate metadata.",
    tests:
      "Unit tests in event.rs and sequence.rs; Parquet contract tests under engine/tests/shared/integration/parquet/.",
    reusability:
      "Meaning is reusable; the types are one physical representation.",
    changes:
      "Treat these as the exact owned profile of a semantic contract. Add compact forms with bound context.",
    destination: "Exists as src/domain/canonical/.",
    open: "Which fields are contract and which are optional metadata (D001).",
  },
  {
    id: "research-execution",
    name: "Generic trade execution and projections",
    category: "Extract with minimal modifications",
    stage: "normalization",
    state: "Not copied",
    paths: [
      `${R}/parsing/trades/src/normalize.rs`,
      `${R}/parsing/trades/src/normalize/quantity.rs`,
    ],
    responsibility:
      "Project exchange trade messages into Execution records of a chosen representation.",
    implementation:
      "Execution<'a, P, Q, M>, Settings binding route, instrument and decoders, Metadata selection, Native and Converted quantity policies, atomic Batch output.",
    dependencies:
      "finthesis-conversion, finthesis-numerical, finthesis-sdk, finthesis-subscription, finthesis-exchanges.",
    guarantees:
      "A failed row rejects the whole message. Instrument, market, symbol and native unit are checked before decoding. Exact conversions only.",
    tests: `${R}/parsing/trades/tests/normalize.rs and conformance.rs.`,
    reusability:
      "The closest existing design to the proposed direct normalization.",
    changes:
      "Separate the generic record and policies from venue routes. Allow sinks other than an owned vector. Decode converted quantities without a text round trip.",
    destination: "Trade contract and normalization modules.",
    open: "How much of the venue identity the generic record should know.",
  },
  {
    id: "trade-parsers",
    name: "Live trade message parsers",
    category: "Generalize",
    stage: "parsing",
    state: "Not copied",
    paths: [
      `${R}/parsing/trades/src/json.rs`,
      `${R}/parsing/trades/src/sbe.rs`,
      `${R}/parsing/trades/src/lib.rs`,
    ],
    responsibility: "Typed, borrowing decoding of venue JSON and SBE trades.",
    implementation:
      "serde projections that borrow strings and numeric tokens from the message; SBE records validated by a subscription plan.",
    dependencies:
      "finthesis-subscription (plans and framing), finthesis-exchanges (catalogue), serde_json.",
    guarantees:
      "Named fields only, exact numeric tokens, one message is published completely or not at all.",
    tests: `${R}/parsing/trades/tests/conformance.rs.`,
    reusability:
      "Decoding is reusable. Plans and catalogues are exchange connectivity, which Spectra does not take on.",
    changes:
      "Parse from bytes plus a declared layout, so no connection or subscription type is required.",
    destination: "Parsing module; connectivity types stay outside.",
    open: "Whether venue parsers live in Spectra or in the producer of the bytes.",
  },
  {
    id: "historical-formats",
    name: "Declared-profile parsers (CSV, JSONL, XLSX)",
    category: "Extract directly",
    stage: "parsing",
    state: "Copied into Spectra",
    paths: [
      `${S}/formats/trades/processor.rs`,
      `${S}/formats/depth/processor.rs`,
      `${S}/io/source/reader.rs`,
      `${S}/io/decode/csv.rs`,
    ],
    responsibility:
      "Read bounded, possibly compressed sources and map declared fields to canonical records.",
    implementation:
      "TOML profiles resolve headers or positions; processors build Trade and depth outcomes.",
    dependencies: "csv, flate2, zip, tar, quick-xml, serde.",
    guarantees: "Bounded readers, categorized integrity failures.",
    tests: "engine/tests/shared/contracts/decode/ and contracts/depth/.",
    reusability: "High for historical work.",
    changes:
      "Emit into a caller-chosen sink instead of constructing owned strings per row.",
    destination: "Exists as src/formats/ and src/io/.",
    open: "Whether the hot loop can avoid per-record symbol and stream clones.",
  },
  {
    id: "depth-repr",
    name: "Compact depth messages",
    category: "Extract directly",
    stage: "contracts",
    state: "Not copied",
    paths: [`${R}/depth/src/lib.rs`, `${R}/sdk/src/depth.rs`],
    responsibility:
      "Represent one L2 message without imposing a book or policy.",
    implementation:
      "Context, Coverage, Header, Level, Split and Flat layouts, Batch with a statically typed operation, and the Visit capability.",
    dependencies: "finthesis-sdk only.",
    guarantees:
      "Snapshot, absolute, relative and observation are different types. Contexts must be equal before keys are compared. Coverage bounds absence.",
    tests: `${R}/depth/tests/representations.rs and shared.rs; ${R}/sdk/tests/ui/.`,
    reusability: "High and already storage independent.",
    changes: "Name it as the depth part of the semantic contract.",
    destination: "Depth contract module.",
    open: "Whether columnar depth batches need their own Rows implementation.",
  },
  {
    id: "books",
    name: "Statically selected order books",
    category: "Extract directly",
    stage: "state",
    state: "Not copied",
    paths: [
      `${R}/books/src/lib.rs`,
      `${R}/books/src/dense.rs`,
      `${R}/books/src/sparse.rs`,
      `${R}/books/src/mutation.rs`,
    ],
    responsibility: "Apply depth batches and answer capability queries.",
    implementation:
      "BTreeBook, SortedVecBook and DenseBook over integer units, with optional change emission and capacity limits.",
    dependencies: "finthesis-depth, finthesis-sdk.",
    guarantees:
      "Atomic apply, checked quantity arithmetic, unknown distinguished from absent outside coverage.",
    tests: `${R}/books/tests/stores.rs.`,
    reusability: "High for exact integer units.",
    changes:
      "Level views are returned by value; check what a borrowed adapter over an external book needs.",
    destination: "Book module behind the capability traits.",
    open: "Relation to the Decimal BookStore of the historical path.",
  },
  {
    id: "book-store",
    name: "Historical book store and sequence tracking",
    category: "Reference implementation",
    stage: "state",
    state: "Copied into Spectra",
    paths: [
      `${S}/domain/book/store.rs`,
      `${S}/domain/book/batch.rs`,
      `${S}/domain/book/sequence.rs`,
    ],
    responsibility:
      "Rebuild books during historical normalization and check continuity.",
    implementation:
      "BTreeMap per side keyed by Decimal price; consecutive, ranged and unsequenced policies.",
    dependencies: "rust_decimal, shared errors and limits.",
    guarantees: "Batches are validated completely before mutation.",
    tests: "engine/tests/shared/contracts/book/.",
    reusability: "A readable reference for differential tests.",
    changes: "Keep as reference; faster stores are compared against it.",
    destination: "Exists as src/domain/book/.",
    open: "Whether one book contract can serve both.",
  },
  {
    id: "merge",
    name: "Bounded k-way merge",
    category: "Extract directly",
    stage: "merge",
    state: "Copied into Spectra",
    paths: [
      `${S}/merge/kway.rs`,
      `${S}/merge/ordering.rs`,
      "engine/src/lab/merge",
    ],
    responsibility: "Order events of several sources deterministically.",
    implementation:
      "HeadQueue holds one head per source under MergeKey (timestamp, stream rank, task rank, ordinal); the lab engine partitions and materializes.",
    dependencies: "Core: standard library. Engine: Arrow, Parquet, job types.",
    guarantees:
      "O(sources) memory, regression detection, a depth message is never split.",
    tests: "Unit tests in kway.rs; engine/tests/historical/merge/.",
    reusability: "The head queue is generic over its payload.",
    changes: "Separate the merge engine from FinThesis job identity.",
    destination: "Exists as src/merge/.",
    open: "Availability time as an ordering key beside event time.",
  },
  {
    id: "historical-conversion",
    name: "Historical conversion engine",
    category: "Redesign around existing algorithms",
    stage: "conversion",
    state: "Copied into Spectra",
    paths: [
      `${S}/conversion/decimal.rs`,
      `${S}/conversion/graph.rs`,
      `${S}/conversion/planner.rs`,
      `${S}/conversion/reference.rs`,
      "engine/src/lab/convert",
    ],
    responsibility:
      "Value amounts in another currency through reference prices.",
    implementation:
      "Decimal256 arithmetic at scale 28 with half-even rounding, a conversion graph and as-of reference selection.",
    dependencies: "arrow-buffer, num-bigint, Arrow, Parquet, job types.",
    guarantees:
      "Explicit precision limit, half-even rounding, missing, future and stale references are distinct outcomes.",
    tests: "engine/tests/shared/conversion/ and historical/convert/.",
    reusability: "Algorithms yes; job and publication structure no.",
    changes: "Lift the valuation rules out of the job pipeline.",
    destination: "Exists as src/convert/; a library boundary is proposed.",
    open: "Rounding here against exact-or-refuse in the research converter.",
  },
  {
    id: "exact-conversion",
    name: "Exact denomination conversion and causal selection",
    category: "Extract with minimal modifications",
    stage: "conversion",
    state: "Not copied",
    paths: [
      `${R}/conversion/src/lib.rs`,
      `${R}/conversion/src/causal.rs`,
      `${R}/sdk/src/causal.rs`,
    ],
    responsibility:
      "Convert between base, quote and contracts, and select references that were known at decision time.",
    implementation:
      "Ratio over i128 with factor cancellation; Stamp, Availability and Decision as time coordinates.",
    dependencies: "finthesis-numerical, finthesis-sdk, optional exchanges.",
    guarantees:
      "Exact finite decimal result or an error; recurring quotients are refused. Event time and availability bounds both apply.",
    tests: `${R}/conversion/tests/causal.rs and unit tests in lib.rs.`,
    reusability: "High. No storage or job dependency.",
    changes:
      "Return a typed value in addition to the text token the parser decodes again.",
    destination: "Conversion module.",
    open: "Representation of exact rationals that have no finite decimal form.",
  },
  {
    id: "features-prototype",
    name: "Feature prototype",
    category: "Reuse tests and mathematical contracts",
    stage: "features",
    state: "Not copied",
    paths: [
      `${R}/spectra/src/lib.rs`,
      `${R}/spectra/src/spatial.rs`,
      `${R}/spectra/src/intensity.rs`,
    ],
    responsibility:
      "Bars, candles, footprint, spread ladder and arrival intensity over normalized observations.",
    implementation:
      "Its own Tick of u64 time and i64 price and quantity, converted from Execution over FixedPoint with base units.",
    dependencies: "The FinThesis research crates, serde.",
    guarantees:
      "Checked integer accumulation, refusals leave state unchanged, a bar is available only when a later input proves closure.",
    tests: `${R}/spectra/tests/features.rs and workload.rs.`,
    reusability:
      "Behaviour and tests transfer; the input types do not have to.",
    changes:
      "Read through a trade view capability; accept any top-of-book implementation, not only Level<i64, i64>.",
    destination: "Feature and sampling modules.",
    open: "Which accumulator widths a generic feature must declare.",
  },
  {
    id: "instruments",
    name: "Instrument specifications",
    category: "Generalize",
    stage: "contracts",
    state: "Copied into Spectra",
    paths: [
      `${S}/domain/instrument/spec.rs`,
      `${S}/domain/instrument/identity.rs`,
      `${S}/domain/instrument/catalog.rs`,
    ],
    responsibility: "Say what a price and a quantity of an instrument mean.",
    implementation:
      "InstrumentSpec with kind, contract kind, tick size, contract value and asset.",
    dependencies: "rust_decimal, serde.",
    guarantees: "Contract quantities require a contract kind, value and asset.",
    tests: "engine/tests/shared/contracts/instrument/catalog.rs.",
    reusability: "Good core; lacks fields that compact representations need.",
    changes:
      "Add revision, lot size, price and quantity quanta and effective time.",
    destination: "Exists as src/domain/instrument/.",
    open: "How specification changes inside one dataset are represented.",
  },
  {
    id: "integrity",
    name: "Integrity policy and accounting",
    category: "Extract with minimal modifications",
    stage: "integrity",
    state: "Copied into Spectra",
    paths: [
      `${S}/validation/observations.rs`,
      `${S}/validation/integrity.rs`,
      `${S}/historical/integrity.rs`,
      `${S}/historical/policies.rs`,
    ],
    responsibility: "Count checks, decide what to do on failure.",
    implementation:
      "Seven integrity categories with per-unit observation accounting and configured actions.",
    dependencies: "Shared errors, serde.",
    guarantees: "A failing category replaces its success within one unit.",
    tests:
      "engine/tests/historical/normalize/integrity_accounting.rs and resources/integrity_policy.rs.",
    reusability: "High.",
    changes: "Carry validity with data so downstream consumers can see it.",
    destination: "Exists as src/validation/ and src/runtime/.",
    open: "One validity type from feed gap to feature value.",
  },
  {
    id: "config",
    name: "Runtime configuration and schema metadata",
    category: "Redesign around existing algorithms",
    stage: "execution",
    state: "Copied into Spectra",
    paths: [`${S}/historical/config.rs`, `${S}/historical/config/schema.rs`],
    responsibility: "Load, validate and describe operation settings.",
    implementation:
      "Strict serde structs plus authoring metadata: kind, constraint, default, choices, dependencies.",
    dependencies: "serde, serde_json, toml.",
    guarantees: "Unknown fields are rejected.",
    tests: "Unit tests under engine/src/shared/historical/config/.",
    reusability: "The schema-with-metadata idea is the strong part.",
    changes: "Cover all components, representations included.",
    destination: "Exists as src/runtime/; the unified schema is proposed.",
    open: "How static and runtime choices are declared in one schema.",
  },
  {
    id: "terminal",
    name: "Terminal primitives",
    category: "Extract directly",
    stage: "interfaces",
    state: "Not copied",
    paths: [
      `${S}/terminal/guard.rs`,
      `${S}/terminal/palette.rs`,
      `${S}/terminal/widgets.rs`,
      `${S}/terminal/format.rs`,
      `${S}/terminal/interrupt.rs`,
    ],
    responsibility: "Restore the terminal, format values, draw panels.",
    implementation:
      "A guard that restores on exit, error and panic; a palette, a panel widget and formatting helpers.",
    dependencies: "ratatui, crossterm.",
    guarantees: "One owner of the terminal; restoration before panic output.",
    tests: "No dedicated tests found.",
    reusability: "High and small.",
    changes: "Spectra's palette and names.",
    destination: "A terminal module behind a feature flag.",
    open: "How much styling should be shared with other projects.",
  },
  {
    id: "tui",
    name: "Job dashboards and observer",
    category: "Reference implementation",
    stage: "interfaces",
    state: "Not copied",
    paths: [
      "engine/src/tui/processing.rs",
      "engine/src/tui/merging.rs",
      "engine/src/tui/conversion.rs",
      "engine/src/tui/observer.rs",
      "engine/src/tui/frames.rs",
    ],
    responsibility: "Show a running FinThesis job; detach and reattach.",
    implementation:
      "State and view per operation; a single-slot frame channel so computation never waits for the screen.",
    dependencies: "FinThesis job and progress types.",
    guarantees: "The observer never starts or signals the engine job.",
    tests: "engine/src/tui/processing/tests.rs, conversion/tests.rs.",
    reusability: "The separation of state, view and transport is the lesson.",
    changes: "Redraw around Spectra's own events.",
    destination: "A proposed terminal application.",
    open: "Protocol between the terminal and an execution process.",
  },
  {
    id: "acquisition",
    name: "Acquisition, discovery and catalogue",
    category: "Remain in FinThesis",
    stage: "outside",
    state: "Not to be copied",
    paths: ["forge/historical", "forge/markets", "forge/catalog"],
    responsibility:
      "Find markets, download and keep archives, catalogue instruments.",
    implementation: "The FinThesis Python application.",
    dependencies: "Exchange services.",
    guarantees: "Outside this proposal.",
    tests: "forge/tests/.",
    reusability: "Spectra consumes the files; it does not need this code.",
    changes: "None for Spectra.",
    destination: "Stays in FinThesis.",
    open: "Format of the specification hand-off to Spectra.",
  },
  {
    id: "research",
    name: "Research environment and evaluation",
    category: "Remain in FinThesis",
    stage: "outside",
    state: "Not to be copied",
    paths: ["studio", "forge/lab", "forge/orchestration"],
    responsibility:
      "Notebooks, experiment orchestration, statistics, machine learning and reporting.",
    implementation: "FinThesis Studio and Python packages.",
    dependencies: "Python stack.",
    guarantees: "Outside this proposal.",
    tests: "forge/tests/.",
    reusability: "A consumer of Spectra.",
    changes: "Would call Spectra through its library or executables.",
    destination: "Stays in FinThesis.",
    open: "Python interface shape.",
  },
  {
    id: "latensia",
    name: "Live connectivity, execution and composition",
    category: "Remain in Latensia",
    stage: "outside",
    state: "Not to be copied",
    paths: [
      "latensia:workshop/components/connectivity",
      "latensia:workshop/components/execution",
      "latensia:workshop/builder",
      "latensia:engine/src/live",
    ],
    responsibility:
      "Exchange sessions, order handling, static application composition and deployment.",
    implementation:
      "Latensia's components and builder. It already holds copies of the FinThesis numerical, depth, book, conversion, trade and feature crates under marketforge names.",
    dependencies: "tokio, network clients.",
    guarantees: "Outside this proposal.",
    tests: "latensia: workshop/conformance, workshop/sdk/tests.",
    reusability: "A consumer of Spectra that binds components at build time.",
    changes:
      "If Spectra is adopted, depend on it instead of keeping parallel copies.",
    destination: "Stays in Latensia.",
    open: "Which repository owns the shared foundations.",
  },
];

/** Source address of a path; entries prefixed latensia: live there. */
export function sourceHref(path: string) {
  const latensia = path.startsWith("latensia:");
  const repo = latensia ? "latensia" : "finthesis";
  const file = latensia ? path.slice("latensia:".length) : path;
  const kind = /\.[a-z]+$/.test(file) ? "blob" : "tree";
  return `https://github.com/flowdrivenml/${repo}/${kind}/${reviewed[repo]}/${file}`;
}
