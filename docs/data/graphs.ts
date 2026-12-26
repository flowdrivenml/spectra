// Graph definitions only. Rendering lives in components/diagrams/graph.tsx.
// Embed one in any MDX page with <Diagram name="pipeline" />.

export type Kind =
  | "input"
  | "prepare"
  | "state"
  | "sampling"
  | "operator"
  | "feature"
  | "output"
  | "consumer";

export type GraphNode = {
  kind: Kind;
  label: string;
  summary: string;
  inputs?: string;
  outputs?: string;
  /** Whether the stage can run incrementally or needs complete history. */
  history?: string;
  /** Site-relative link, for example "/execution/offline/". */
  href?: string;
};

export type GraphSpec = {
  title: string;
  caption: string;
  direction?: "LR" | "TB";
  /** Canvas height in pixels when the automatic height does not suit. */
  height?: number;
  nodes: Record<string, GraphNode>;
  edges: [from: string, to: string, label?: string, dashed?: boolean][];
};

const causal = "Incremental: each output depends only on events seen so far.";

const projectPipeline: GraphSpec = {
  title: "spectra run",
  caption:
    "One process. Materialized mode writes and rereads every stage; hybrid mode writes the chosen boundaries while forwarding.",
  nodes: {
    files: {
      kind: "input",
      label: "Source files",
      summary: "CSV trades and JSON Lines depth, plain or compressed.",
    },
    normalize: {
      kind: "prepare",
      label: "Decode and normalize",
      summary: "One source per stream, read incrementally.",
      history: causal,
    },
    merge: {
      kind: "operator",
      label: "Merge",
      summary: "By timestamp, stream rank and position in the stream.",
      history: causal,
    },
    convert: {
      kind: "operator",
      label: "Convert",
      summary: "Optional. Uses only strictly earlier reference trades.",
      history: causal,
    },
    dataset: {
      kind: "output",
      label: "Dataset",
      summary:
        "Parquet and a manifest, renamed into place when the run succeeds.",
    },
  },
  edges: [
    ["files", "normalize"],
    ["normalize", "merge"],
    ["merge", "convert"],
    ["convert", "dataset"],
  ],
};

const overview: GraphSpec = {
  title: "Proposed scope of Spectra",
  caption:
    "Select a box to see its role. Spectra is the middle of this picture: acquisition and research stay outside.",
  nodes: {
    sources: {
      kind: "input",
      label: "Recordings and feeds",
      summary:
        "Exchange archives, existing canonical datasets or events supplied by another program.",
      outputs: "Trades and depth updates",
    },
    prepare: {
      kind: "prepare",
      label: "Preparation",
      summary:
        "Parsing, normalization, validation and optional merging. Normalization, merging and conversion exist today.",
      outputs: "Canonical ordered events",
      href: "/proposal/capabilities/",
    },
    state: {
      kind: "state",
      label: "Market state",
      summary: "Order book reconstruction and structural observations.",
      outputs: "Spread, mid-price, depth, trade direction",
      href: "/features/structural-data/",
    },
    sampling: {
      kind: "sampling",
      label: "Sampling",
      summary:
        "Decides when rows are emitted: time, activity or imbalance. A feature with its own clock, such as VPIN on volume buckets, is read at these boundaries together with its age.",
      outputs: "Sample boundaries",
      href: "/features/sampling/",
    },
    features: {
      kind: "feature",
      label: "Features",
      summary:
        "Stateful operators and reducers, computed once and shared between parameter variations.",
      outputs: "Columnar feature tables",
      href: "/features/",
    },
    visual: {
      kind: "output",
      label: "Visualization",
      summary: "A future consumer of events, state, boundaries and features.",
      href: "/visualization/",
    },
    research: {
      kind: "consumer",
      label: "Research environments",
      summary:
        "Selection, statistics, models and decisions. Any downstream consumer.",
    },
  },
  edges: [
    ["sources", "prepare"],
    ["prepare", "state"],
    ["prepare", "sampling"],
    ["state", "features"],
    ["sampling", "features"],
    ["features", "research"],
    ["features", "visual"],
    ["state", "visual", undefined, true],
  ],
};

const pipeline: GraphSpec = {
  title: "Processing pipeline and entry points",
  caption:
    "Dashed edges are entry points or optional stages. A run uses only the stages its input and requested features require.",
  height: 860,
  nodes: {
    raw: {
      kind: "input",
      label: "Raw exchange recordings",
      summary: "Archives or captures in an exchange's own representation.",
      outputs: "Bytes, one source layout per exchange and product",
    },
    normalized: {
      kind: "input",
      label: "Normalized trades or depth",
      summary:
        "Data already converted to a documented schema, by a user's own tooling. Enters after parsing and normalization but is still validated.",
      outputs: "Canonical columns, per stream",
    },
    live: {
      kind: "input",
      label: "Incrementally supplied events",
      summary:
        "An external system owns connectivity and passes events in. It must also report gaps and resynchronizations.",
      outputs: "Events and validity changes",
      href: "/execution/incremental/",
    },
    parse: {
      kind: "prepare",
      label: "1 · Parse",
      summary: "Exchange-specific decoding, isolated from all computation.",
      inputs: "Raw records",
      outputs: "Typed exchange records",
      history: causal,
    },
    normalize: {
      kind: "prepare",
      label: "2 · Normalize",
      summary:
        "Exact decimals, explicit units, aggressor side and both exchange and receipt timestamps where available.",
      inputs: "Typed records, instrument specifications",
      outputs: "Canonical records",
      history: causal,
    },
    integrity: {
      kind: "prepare",
      label: "3 · Validate",
      summary:
        "Sequence continuity, ordering, crossed books and coverage. Failures mark a segment boundary rather than being silently repaired.",
      inputs: "Canonical records",
      outputs: "Accepted events plus validity segments",
      history:
        "Incremental for sequence checks. Whole-file checksums are historical only.",
    },
    canonical: {
      kind: "prepare",
      label: "4 · Canonical events",
      summary:
        "The stable contract between preparation and computation. Canonical historical datasets can enter here.",
      inputs: "Accepted events",
      outputs: "Columnar trade and depth batches",
      href: "/decisions/#d001-canonical-market-event-representation",
    },
    merge: {
      kind: "prepare",
      label: "5 · Merge (optional)",
      summary:
        "Deterministic k-way merge. Needed only when a calculation reads more than one stream in order.",
      inputs: "Ordered streams",
      outputs: "One ordered stream with tie-break rules",
      history:
        "Historical merge sees complete files. A live merge needs an explicit lateness rule.",
    },
    convert: {
      kind: "prepare",
      label: "6 · Convert (optional)",
      summary:
        "Valuation in a common quote asset, using only references available at each event.",
      inputs: "Events and reference prices",
      outputs: "Events with appended valuations",
      history: causal,
    },
    books: {
      kind: "state",
      label: "7 · Market state",
      summary: "Order book reconstruction from snapshots and updates.",
      inputs: "Depth events",
      outputs: "Book state, best quotes, levels",
      history: causal,
      href: "/features/structural-data/",
    },
    sampling: {
      kind: "sampling",
      label: "8 · Sampling",
      summary: "Time, activity, imbalance or custom boundaries.",
      inputs: "Only the columns the clock needs",
      outputs: "Boundary table",
      history:
        "Most clocks are incremental. Thresholds calibrated on a whole session are not causal.",
      href: "/features/sampling/",
    },
    structural: {
      kind: "feature",
      label: "9 · Structural features",
      summary: "Direct observations of trades and book transitions.",
      inputs: "Events and market state",
      outputs: "Spread, microprice, liquidity changes, signed volume",
      history: causal,
      href: "/features/structural-data/",
    },
    transforms: {
      kind: "operator",
      label: "10 · Transforms",
      summary: "EWMA, rolling statistics, entropy, regression and filters.",
      inputs: "Observation series",
      outputs: "Persistent state",
      history:
        "Incremental when recursive. Full-sample scaling or smoothing is historical only.",
      href: "/features/statistical-operators/",
    },
    aggregate: {
      kind: "operator",
      label: "11 · Aggregate",
      summary: "Snapshot continuous state and finalize window reducers.",
      inputs: "State and boundaries",
      outputs: "One row per sample",
      history: causal,
    },
    cache: {
      kind: "output",
      label: "12 · Intermediate reuse",
      summary:
        "Boundaries and expensive series kept in memory or persisted under a content identity.",
      inputs: "Any deterministic intermediate",
      outputs: "Reusable datasets",
      href: "/execution/parameter-sweeps/",
    },
    output: {
      kind: "output",
      label: "13 · Output",
      summary: "Partitioned columnar datasets with configuration identity.",
      inputs: "Sample rows",
      outputs: "Parquet and Arrow",
    },
    consume: {
      kind: "consumer",
      label: "14 · Visualize and consume",
      summary: "Research environments, replay and charts, external programs.",
      inputs: "Feature tables, events, state",
      href: "/visualization/",
    },
  },
  edges: [
    ["raw", "parse"],
    ["parse", "normalize"],
    ["normalize", "integrity"],
    ["normalized", "integrity", "enter", true],
    ["live", "integrity", "enter", true],
    ["integrity", "canonical"],
    ["canonical", "merge", undefined, true],
    ["merge", "convert", undefined, true],
    ["canonical", "books"],
    ["canonical", "sampling"],
    ["convert", "sampling", undefined, true],
    ["books", "structural"],
    ["canonical", "structural"],
    ["structural", "transforms"],
    ["transforms", "aggregate"],
    ["sampling", "aggregate"],
    ["sampling", "cache", undefined, true],
    ["transforms", "cache", undefined, true],
    ["aggregate", "output"],
    ["output", "consume"],
  ],
};

const streams: GraphSpec = {
  title: "Read the narrowest sufficient stream",
  caption:
    "Each class of computation reads only what it needs. A trade-only feature never scans depth records.",
  nodes: {
    trades: {
      kind: "input",
      label: "Trades A",
      summary: "Trade stream of one instrument on one exchange.",
    },
    depth: {
      kind: "input",
      label: "Depth A",
      summary:
        "Depth updates of the same instrument, usually far more numerous.",
    },
    other: {
      kind: "input",
      label: "Streams B",
      summary: "Another instrument or another exchange.",
    },
    merged: {
      kind: "prepare",
      label: "Merged A",
      summary: "Trades and depth of A in one deterministic order.",
    },
    aligned: {
      kind: "prepare",
      label: "Aligned A + B",
      summary:
        "Requires an explicit ordering and availability rule across clocks that are not synchronized.",
      href: "/decisions/#d009-cross-instrument-synchronization",
    },
    tradeOnly: {
      kind: "feature",
      label: "Trade-only features",
      summary: "VPIN, tick bars, trade intensity, signed volume.",
    },
    depthOnly: {
      kind: "feature",
      label: "Depth-only features",
      summary: "Spread, microprice, depth profiles, order flow imbalance.",
    },
    combined: {
      kind: "feature",
      label: "Trade + depth features",
      summary: "Absorption, withdrawal and provision, effective spread.",
    },
    cross: {
      kind: "feature",
      label: "Cross-market features",
      summary: "Price differences, lead-lag and aggregated liquidity.",
    },
  },
  edges: [
    ["trades", "tradeOnly"],
    ["depth", "depthOnly"],
    ["trades", "merged"],
    ["depth", "merged"],
    ["merged", "combined"],
    ["merged", "aligned"],
    ["other", "aligned"],
    ["aligned", "cross"],
  ],
};

// Used by <DependencyExplorer />. Feature nodes are the selectable targets.
const computation: GraphSpec = {
  title: "Logical computation graph",
  caption:
    "Operators shared by several features appear once. Unused branches fade out.",
  direction: "LR",
  height: 520,
  nodes: {
    trades: {
      kind: "input",
      label: "Trades",
      summary: "Canonical trade batches.",
    },
    depth: {
      kind: "input",
      label: "Depth",
      summary: "Canonical depth batches.",
    },
    signed: {
      kind: "operator",
      label: "Signed volume",
      summary: "Stateless: volume times aggressor sign.",
    },
    book: {
      kind: "state",
      label: "Order book",
      summary: "Stateful reconstruction. Usually the expensive shared node.",
    },
    quotes: {
      kind: "operator",
      label: "Best quotes",
      summary: "Best bid and ask price and size after each update.",
    },
    buckets: {
      kind: "sampling",
      label: "Volume buckets",
      summary:
        "Raw equal-volume buckets built from the trades. VPIN's own clock, independent of the output clock.",
    },
    bars: {
      kind: "sampling",
      label: "Bar boundaries",
      summary:
        "The sampling clock of the output table. Changing it leaves volume buckets and the raw VPIN series valid.",
    },
    ofi: {
      kind: "operator",
      label: "OFI contributions",
      summary: "Per-update order flow from consecutive best quotes.",
    },
    mid: {
      kind: "operator",
      label: "Mid-price change",
      summary: "Change of the mid-price over each bar.",
    },
    vpin: {
      kind: "operator",
      label: "Raw VPIN series",
      summary:
        "Rolling mean of bucket imbalance, computed each time a volume bucket completes.",
      href: "/features/toxicity/vpin/",
    },
    vpinBar: {
      kind: "feature",
      label: "VPIN",
      summary:
        "The latest raw value completed by each bar boundary, with its observation age and validity. Only this node depends on the output clock.",
      href: "/features/toxicity/vpin/",
    },
    ofiBar: {
      kind: "feature",
      label: "Bar OFI",
      summary: "Sum of contributions inside each bar.",
      href: "/features/order-flow/order-flow-imbalance/",
    },
    lambda: {
      kind: "feature",
      label: "Kyle's lambda",
      summary: "Rolling slope of mid-price change on signed volume.",
      href: "/features/liquidity-and-impact/",
    },
    spread: {
      kind: "feature",
      label: "Bar spread",
      summary: "Spread observed at each boundary.",
      href: "/features/structural-data/",
    },
  },
  edges: [
    ["trades", "signed"],
    ["signed", "buckets"],
    ["buckets", "vpin"],
    ["vpin", "vpinBar"],
    ["bars", "vpinBar"],
    ["trades", "bars"],
    ["depth", "book"],
    ["book", "quotes"],
    ["quotes", "ofi"],
    ["quotes", "mid"],
    ["quotes", "spread"],
    ["ofi", "ofiBar"],
    ["bars", "ofiBar"],
    ["signed", "lambda"],
    ["mid", "lambda"],
    ["bars", "lambda"],
    ["bars", "mid"],
    ["bars", "spread"],
  ],
};

const execution: GraphSpec = {
  title: "Execution architecture",
  caption:
    "A logical plan says what to compute. The physical plan decides batching, grouping and workers, and is open to change.",
  nodes: {
    config: {
      kind: "input",
      label: "Requested features",
      summary: "Feature names, parameters, inputs and sampling definitions.",
    },
    planner: {
      kind: "operator",
      label: "Planner",
      summary:
        "Expands parameters, removes duplicate subexpressions and groups work.",
      outputs: "Physical plan and memory estimate",
      href: "/execution/computational-graph/",
    },
    source: {
      kind: "input",
      label: "Parquet or events",
      summary: "Column projection and row-group pruning happen here.",
    },
    decoder: {
      kind: "prepare",
      label: "Decoder",
      summary: "Produces immutable Arrow batches, shared by reference.",
      href: "/execution/offline/",
    },
    queues: {
      kind: "prepare",
      label: "Bounded queues",
      summary: "Backpressure stops the decoder when consumers fall behind.",
      href: "/execution/memory/",
    },
    workers: {
      kind: "feature",
      label: "Stateful workers",
      summary:
        "Each owns its feature state and consumes batches in chronological order.",
      href: "/execution/cpu-scheduling/",
    },
    store: {
      kind: "state",
      label: "Intermediate store",
      summary: "Memory or persisted datasets keyed by content identity.",
      href: "/execution/parameter-sweeps/",
    },
    assembler: {
      kind: "output",
      label: "Output assembler",
      summary: "Joins worker results by sample identifier and writes them.",
    },
  },
  edges: [
    ["config", "planner"],
    ["planner", "decoder", "projection"],
    ["source", "decoder"],
    ["decoder", "queues"],
    ["queues", "workers"],
    ["planner", "workers", "assignment", true],
    ["workers", "store"],
    ["store", "workers", "reuse", true],
    ["workers", "assembler"],
  ],
};

const twoPass: GraphSpec = {
  title: "Two-pass historical execution",
  caption:
    "Pass one establishes boundaries. Pass two computes compatible features against them.",
  direction: "LR",
  nodes: {
    events: {
      kind: "input",
      label: "Ordered events",
      summary: "The same files, read twice with different projections.",
    },
    clock: {
      kind: "sampling",
      label: "Pass 1 · clock",
      summary: "Runs only the sampling rule and reads only its columns.",
    },
    table: {
      kind: "output",
      label: "Boundary table",
      summary:
        "Sample id, first and closing event position, event time and availability time.",
    },
    a: {
      kind: "feature",
      label: "Pass 2 · worker A",
      summary: "Trade-only group.",
    },
    b: {
      kind: "feature",
      label: "Pass 2 · worker B",
      summary: "Depth group.",
    },
    out: {
      kind: "output",
      label: "Join by sample id",
      summary: "Workers never need to synchronize with each other.",
    },
  },
  edges: [
    ["events", "clock"],
    ["clock", "table"],
    ["table", "a"],
    ["table", "b"],
    ["events", "a", undefined, true],
    ["events", "b", undefined, true],
    ["a", "out"],
    ["b", "out"],
  ],
};

const visualization: GraphSpec = {
  title: "Proposed visualization boundaries",
  caption:
    "Computation never waits for the screen. The view layer reads bounded, downsampled copies.",
  nodes: {
    recordings: {
      kind: "input",
      label: "Recordings",
      summary: "Historical canonical events.",
    },
    feed: {
      kind: "input",
      label: "External feed",
      summary: "Events supplied by an application that owns connectivity.",
    },
    engine: {
      kind: "state",
      label: "Spectra computation",
      summary: "Book state, boundaries and features at full event resolution.",
    },
    checkpoints: {
      kind: "output",
      label: "Checkpoints",
      summary: "Periodic state copies that make seeking practical.",
    },
    buffer: {
      kind: "prepare",
      label: "View buffer",
      summary: "Bounded, aggregated data for the visible range only.",
    },
    renderer: {
      kind: "consumer",
      label: "Renderer",
      summary: "Canvas or GPU drawing at display refresh rate.",
    },
    app: {
      kind: "consumer",
      label: "Host application",
      summary: "For example a research workspace page.",
    },
  },
  edges: [
    ["recordings", "engine"],
    ["feed", "engine", undefined, true],
    ["engine", "checkpoints"],
    ["checkpoints", "engine", "seek", true],
    ["engine", "buffer", "columnar"],
    ["buffer", "renderer"],
    ["renderer", "app"],
  ],
};

const canonicalPipeline: GraphSpec = {
  title: "In-memory processing",
  caption:
    "Implemented components. Profile and merge strategy are chosen once, before the first event.",
  direction: "TB",
  nodes: {
    records: {
      kind: "input",
      label: "Source records",
      summary: "CSV trade records and depth messages supplied by the caller.",
      outputs: "Raw fields",
    },
    normalize: {
      kind: "prepare",
      label: "Normalization",
      summary: "Exact decoding, quantity units and depth book rules.",
      inputs: "Raw fields",
      outputs: "Normalized events",
      href: "/documentation/next/normalization/",
    },
    encode: {
      kind: "prepare",
      label: "Profile encoding",
      summary: "Decimal values or exact tick and lot counts.",
      inputs: "Normalized events, instrument context",
      outputs: "Canonical records",
      href: "/documentation/next/components/architecture/",
    },
    merge: {
      kind: "operator",
      label: "Chronological merge",
      summary: "Binary heap or linear scan over one head per source.",
      inputs: "Ordered sources",
      outputs: "One timeline",
      href: "/documentation/next/merging/",
    },
    value: {
      kind: "operator",
      label: "Valuation",
      summary: "Exact rates from the latest strictly earlier reference trade.",
      inputs: "Timeline, reference trades",
      outputs: "Valued observations",
      href: "/documentation/next/conversion/",
    },
    output: {
      kind: "output",
      label: "Observations",
      summary: "Logical values passed to the caller. Nothing is published.",
      inputs: "Valued events",
    },
  },
  edges: [
    ["records", "normalize"],
    ["normalize", "encode"],
    ["encode", "merge"],
    ["merge", "value"],
    ["value", "output"],
  ],
};

const benchmarkTrial: GraphSpec = {
  title: "One benchmark trial",
  caption:
    "Implemented. Measurement happens only after the result has been verified.",
  direction: "TB",
  nodes: {
    request: {
      kind: "input",
      label: "Trial request",
      summary: "Suite, implementation, parameters and seed as versioned JSON.",
      outputs: "Validated request",
    },
    input: {
      kind: "prepare",
      label: "Generate input",
      summary: "Deterministic input, identified by its digest.",
      inputs: "Parameters, seed",
      outputs: "Input",
    },
    verify: {
      kind: "operator",
      label: "Verify",
      summary: "Compare with the reference and check invariants.",
      inputs: "Input, implementation, reference",
      outputs: "Verified or a mismatch",
    },
    measure: {
      kind: "operator",
      label: "Measure",
      summary: "Fresh state for every sample; only the operation is timed.",
      inputs: "Verified implementation",
      outputs: "Samples",
    },
    record: {
      kind: "output",
      label: "Trial record",
      summary: "Stored whether it succeeded or not.",
      inputs: "Status, samples, build and machine",
    },
  },
  edges: [
    ["request", "input"],
    ["input", "verify"],
    ["verify", "measure"],
    ["measure", "record"],
    ["verify", "record", "mismatch", true],
  ],
};

export const graphs = {
  projectPipeline,
  canonicalPipeline,
  benchmarkTrial,
  overview,
  pipeline,
  streams,
  computation,
  execution,
  twoPass,
  visualization,
};
