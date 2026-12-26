// Benchmarkable dimensions of the proposed engine. The comparison matrix is
// generated from this file. "existing" means the code is in this
// repository, not that it has been measured.
import { repository } from "@/lib/site.mjs";

export const benchStatuses = {
  existing: "Existing code",
  draft: "Engineering draft",
  proposed: "Proposed",
  external: "External library",
  research: "Research direction",
} as const;
export type BenchStatus = keyof typeof benchStatuses;

export const domains = {
  data: "Market data processing",
  representation: "Canonical representations",
  book: "Order book structures",
  sampling: "Sampling",
  features: "Feature engineering",
  execution: "Execution engine",
  memory: "Memory management",
  storage: "Storage and I/O",
  hardware: "Hardware acceleration",
} as const;
export type Domain = keyof typeof domains;

export type Source = { label: string; href: string };
export type BenchComponent = {
  domain: Domain;
  name: string;
  status: BenchStatus;
  note: string;
  sources?: Source[];
  /** Site route of a related page, for example "features/sampling/tick-bars". */
  page?: string;
};

const src = (path: string): Source => ({
  label: path.split("/").slice(-2).join("/"),
  href: repository + "/blob/main/" + path,
});

function group(
  domain: Domain,
  rows: [string, BenchStatus, string, Source[]?, string?][],
): BenchComponent[] {
  return rows.map(([name, status, note, sources, page]) => ({
    domain,
    name,
    status,
    note,
    sources,
    page,
  }));
}

const sampling = (
  name: string,
  slug: string,
  status: BenchStatus,
  note: string,
  sources?: Source[],
): [string, BenchStatus, string, Source[]?, string?] => [
  name,
  status,
  note,
  sources,
  "features/sampling/" + slug,
];

const specified = "Specified in the sampling catalogue; no engine code.";
const experimental = "Experimental construction; definition may still change.";

export const benchComponents: BenchComponent[] = [
  ...group("data", [
    [
      "Trade and depth parsing",
      "proposed",
      "Venue formats into typed rows.",
      undefined,
    ],
    [
      "CSV decoding",
      "existing",
      "Compare allocation per record and field selection.",
      [src("src/io/decode/csv.rs")],
    ],
    [
      "JSON decoding",
      "existing",
      "Line-delimited reader with a reused buffer.",
      [src("src/io/source/jsonl.rs")],
    ],
    [
      "Binary decoding",
      "proposed",
      "Simple Binary Encoding trade messages.",
      undefined,
    ],
    [
      "Decompression",
      "existing",
      "gzip and ZIP sources; report compressed and decoded bytes separately.",
      [src("src/io/source/gzip.rs"), src("src/io/source/zip.rs")],
    ],
    [
      "Normalization",
      "existing",
      "Reading, checking and publishing one source stream.",
      [src("src/normalize/scheduler.rs")],
    ],
    [
      "Timestamp conversion",
      "existing",
      "Encodings to nanoseconds.",
      [src("src/normalize/schema/timestamp.rs")],
    ],
    [
      "Fixed-point conversion",
      "proposed",
      "Decimal, fixed-point and integer-tick decoders share one contract.",
      undefined,
    ],
    [
      "Instrument metadata resolution",
      "existing",
      "Lookup cost matters when done per message.",
      [src("src/io/instrument.rs")],
    ],
    [
      "Event merging",
      "existing",
      "K-way merge of ordered sources.",
      [src("src/merge/heads/kway.rs")],
      "documentation/next/merging",
    ],
    [
      "Event ordering",
      "existing",
      "The tie-break rule is part of the result.",
      [src("src/normalize/worker/ordering.rs")],
    ],
    [
      "Integrity validation",
      "existing",
      "Cost of checks, never an option to remove them silently.",
      [src("src/normalize/worker/integrity.rs")],
      "documentation/next/normalization/integrity",
    ],
    [
      "Deduplication",
      "existing",
      "Trade reconciliation and redelivery handling.",
      [src("src/normalize/reconcile.rs")],
    ],
    [
      "Snapshot handling",
      "existing",
      "Checkpoints and snapshot merges.",
      [src("src/merge/depth/checkpoint.rs")],
    ],
    [
      "Order book reconstruction",
      "proposed",
      "See the order book domain for storage choices.",
      undefined,
    ],
    [
      "Output conversion",
      "existing",
      "Measure materialization and publication separately.",
      [src("src/convert/execution/trades/parallel.rs")],
    ],
  ]),
  ...group("representation", [
    ["Array of structures", "proposed", "Plain Rust structs per event."],
    [
      "Structure of arrays",
      "proposed",
      "One array per field; suits vector kernels.",
    ],
    ["Hybrid layouts", "proposed", "Hot fields columnar, cold fields grouped."],
    [
      "Columnar representations",
      "existing",
      "Arrow record batches at file boundaries.",
      [src("src/persistence/parquet/trade_writer.rs")],
    ],
    [
      "Arrow-compatible in-memory batches",
      "external",
      "Apache Arrow layout as the in-memory contract.",
      undefined,
      "execution/memory",
    ],
    [
      "Packed representations",
      "research",
      "Smaller rows against unaligned or bit-level access.",
    ],
    ["Fixed-width records", "proposed", "Predictable offsets and sizes."],
    [
      "Variable-width records",
      "proposed",
      "Depth messages with a variable number of levels.",
      undefined,
    ],
    [
      "Separate event streams",
      "draft",
      "Trade-only work need not traverse depth.",
      undefined,
      "proposal/architecture",
    ],
    [
      "Unified event stream",
      "existing",
      "Merged timeline of trades and depth.",
      [src("src/merge/output/writers/unified_timeline.rs")],
    ],
    ["Batch sizes", "draft", "Sweep, for example 4 Ki to 256 Ki events."],
    [
      "Numeric representations",
      "proposed",
      "Integer ticks, fixed point, decimal, f64.",
      undefined,
    ],
    [
      "Memory alignment strategies",
      "proposed",
      "Cache-line and vector-width alignment.",
    ],
  ]),
  ...group("book", [
    [
      "BTreeMap book",
      "proposed",
      "General reference structure; logarithmic updates.",
      undefined,
    ],
    [
      "Dense price ladder",
      "proposed",
      "Constant-time indexing inside a fixed grid; rejects or counts prices outside it.",
      undefined,
    ],
    [
      "Sparse (paged) price ladder",
      "proposed",
      "Allocate pages of ticks on demand.",
    ],
    [
      "Sorted vectors",
      "proposed",
      "Contiguous; insertion shifts elements.",
      undefined,
    ],
    [
      "Hash map with ordering index",
      "proposed",
      "Fast exact lookup; ordering kept separately.",
    ],
    [
      "Hybrid ladder and tree",
      "proposed",
      "Dense near the touch, sparse far from it.",
    ],
    [
      "Adaptive representations",
      "research",
      "Switch structure at snapshot boundaries.",
      undefined,
      "benchmarking/research-directions",
    ],
    [
      "Top-of-book structures",
      "proposed",
      "Only the best levels; incomplete by design.",
    ],
    [
      "Fixed-depth structures",
      "proposed",
      "Arrays of N levels; needs a refill rule when a level leaves.",
    ],
  ]),
  ...group("sampling", [
    sampling("Time bars", "time-bars", "proposed", "Fixed time intervals."),
    sampling("Tick bars", "tick-bars", "proposed", specified),
    sampling("Volume bars", "volume-bars", "proposed", specified),
    sampling("Dollar bars", "dollar-bars", "proposed", specified),
    sampling(
      "Tick imbalance bars",
      "tick-imbalance-bars",
      "proposed",
      specified,
    ),
    sampling(
      "Volume imbalance bars",
      "volume-imbalance-bars",
      "proposed",
      specified,
    ),
    sampling(
      "Dollar imbalance bars",
      "dollar-imbalance-bars",
      "proposed",
      specified,
    ),
    sampling("Tick run bars", "tick-run-bars", "proposed", specified),
    sampling("Volume run bars", "volume-run-bars", "proposed", specified),
    sampling("Dollar run bars", "dollar-run-bars", "proposed", specified),
    sampling("Range bars", "range-bars", "proposed", specified),
    sampling(
      "Directional-change bars",
      "directional-change-bars",
      "proposed",
      specified,
    ),
    sampling("CUSUM bars", "cusum-bars", "proposed", specified),
    sampling(
      "Absorption impulse",
      "absorption-impulse",
      "research",
      experimental,
    ),
    sampling(
      "Absorption imbalance bars",
      "absorption-imbalance-bars",
      "research",
      experimental,
    ),
    sampling(
      "Absorption run bars",
      "absorption-run-bars",
      "research",
      experimental,
    ),
    sampling("Event-count bars", "event-count-bars", "proposed", specified),
    sampling(
      "Order-flow imbalance bars",
      "order-flow-imbalance-bars",
      "proposed",
      specified,
    ),
    sampling(
      "Price-variation bars",
      "price-variation-bars",
      "proposed",
      specified,
    ),
    sampling(
      "Liquidity-turnover bars",
      "liquidity-turnover-bars",
      "proposed",
      specified,
    ),
    sampling("Surprisal bars", "surprisal-bars", "proposed", specified),
    sampling(
      "Two-sided volume bars",
      "two-sided-volume-bars",
      "research",
      experimental,
    ),
    sampling(
      "Spread-recovery bars",
      "spread-recovery-bars",
      "research",
      experimental,
    ),
    sampling(
      "Liquidity-cost bars",
      "liquidity-cost-bars",
      "research",
      experimental,
    ),
    sampling(
      "Cross-venue divergence bars",
      "cross-venue-divergence-bars",
      "research",
      experimental,
    ),
    sampling(
      "Accumulation and threshold state",
      "thresholds",
      "proposed",
      "Adaptive thresholds, EWMA and rolling statistics inside boundary rules.",
    ),
    sampling(
      "Simultaneous bar types and families",
      "multi-clock",
      "proposed",
      "Shared intermediates against branching and state size.",
    ),
    sampling(
      "Batch and incremental construction",
      "consistency",
      "proposed",
      "Both must produce identical boundaries and availability times.",
    ),
  ]),
  ...group("features", [
    ["Rolling windows", "proposed", "Rolling sums with add and remove."],
    [
      "Moving averages",
      "draft",
      "Including EWMA families.",
      undefined,
      "features/statistical-operators",
    ],
    [
      "Variance and covariance estimators",
      "proposed",
      "Rolling sufficient statistics; recomputation from the window is the check.",
    ],
    [
      "Order flow imbalance",
      "proposed",
      "Event contributions and bar sums.",
      undefined,
      "features/order-flow/order-flow-imbalance",
    ],
    [
      "VPIN",
      "proposed",
      "Batch and incremental forms.",
      undefined,
      "features/toxicity/vpin",
    ],
    [
      "Kyle's lambda",
      "proposed",
      "Rolling regression and a robust variant.",
      undefined,
      "features/liquidity-and-impact",
    ],
    [
      "Liquidity indicators",
      "draft",
      "Spread, depth, replenishment.",
      undefined,
      "features/liquidity-and-impact",
    ],
    [
      "Depth-dependent features",
      "proposed",
      "Ladder and footprint views.",
      undefined,
      "features/spatial",
    ],
    ["Arrival intensity", "proposed", "Exact counts over time.", undefined],
    [
      "Shared intermediates",
      "proposed",
      "Compute once, or recompute when cheaper.",
      undefined,
      "execution/parameter-sweeps",
    ],
    [
      "Incremental statistics",
      "proposed",
      "Constant work per update; drift against recomputation must be tested.",
      undefined,
      "execution/incremental",
    ],
    [
      "Vectorized calculations",
      "proposed",
      "Same definition, different reduction order.",
    ],
    ["Fused calculations", "proposed", "Several features in one traversal."],
    [
      "Independent feature computation",
      "proposed",
      "The unfused reference for fusion experiments.",
    ],
    [
      "Computational graph evaluation",
      "proposed",
      "Interpretation overhead against generated kernels.",
      undefined,
      "execution/computational-graph",
    ],
  ]),
  ...group("execution", [
    [
      "Sequential execution",
      "proposed",
      "The reference plan.",
      undefined,
      "execution/consistency",
    ],
    [
      "Static scheduling",
      "draft",
      "Cost-balanced groups fixed before the run.",
      undefined,
      "execution/cpu-scheduling",
    ],
    [
      "Dynamic scheduling",
      "existing",
      "Threads pulling tasks from a shared queue.",
      [src("src/normalize/scheduler.rs")],
    ],
    [
      "Work stealing",
      "external",
      "Rayon is the obvious candidate.",
      [{ label: "rayon", href: "https://github.com/rayon-rs/rayon" }],
    ],
    [
      "Dedicated worker pools",
      "draft",
      "Separate decode, compute and write capacity.",
      undefined,
      "execution/cpu-scheduling",
    ],
    ["Task-based execution", "proposed", "Graph nodes as tasks."],
    [
      "Cost-aware scheduling",
      "draft",
      "Needs measured costs.",
      undefined,
      "benchmarking/cost-models",
    ],
    [
      "Dependency-aware scheduling",
      "proposed",
      "Order tasks by the graph.",
      undefined,
      "execution/computational-graph",
    ],
    ["Pipeline parallelism", "draft", "Stages connected by bounded queues."],
    ["Instrument parallelism", "proposed", "Independent books and state."],
    [
      "Parameter and feature parallelism",
      "draft",
      "Waves and groups of states.",
      undefined,
      "execution/parameter-sweeps",
    ],
    [
      "Batch parallelism",
      "proposed",
      "Only for operators without carried state.",
    ],
    [
      "CPU affinity and NUMA placement",
      "research",
      "Platform-specific; needs suitable hardware.",
    ],
    [
      "Thread counts and queue capacities",
      "proposed",
      "Sweep worker counts.",
      undefined,
    ],
    ["Task granularity", "proposed", "Overhead against load balance."],
    [
      "Backpressure strategy",
      "draft",
      "Pause, spill, split or defer a slow consumer.",
      undefined,
      "execution/memory",
    ],
    [
      "Materialization and fusion",
      "proposed",
      "Store, stream or recompute intermediates.",
      undefined,
      "execution/parameter-sweeps",
    ],
  ]),
  ...group("memory", [
    ["Standard allocator", "proposed", "Baseline for allocation experiments."],
    [
      "Alternative allocators",
      "external",
      "For example mimalloc or jemalloc bindings; a build variant.",
    ],
    ["Arena allocation", "proposed", "Free a whole batch or sample at once."],
    ["Object pools", "proposed", "Reuse without reallocation."],
    [
      "Preallocation",
      "proposed",
      "The dense book reserves its grid and scratch at construction.",
      undefined,
    ],
    [
      "Buffer reuse",
      "existing",
      "Decoder buffers kept across records.",
      [src("src/io/source/jsonl.rs")],
    ],
    ["Ring buffers", "proposed", "Window state of fixed capacity."],
    [
      "Contiguous storage and cache alignment",
      "proposed",
      "Layout of state families.",
    ],
    ["Chunk sizing", "draft", "Decode, compute and write chunks."],
    [
      "Memory admission budget",
      "existing",
      "Blocking reservation of estimated memory, scratch and file handles.",
      [src("src/runtime/budget.rs")],
    ],
    [
      "Memory mapping",
      "research",
      "Page faults move cost; measure cold and warm separately.",
    ],
    [
      "Zero-copy and copy-on-write",
      "proposed",
      "Lifetimes against retention of large buffers.",
    ],
  ]),
  ...group("storage", [
    [
      "Parquet",
      "existing",
      "Trade and depth writers.",
      [
        src("src/persistence/parquet/trade_writer.rs"),
        src("src/persistence/parquet/depth_writer.rs"),
      ],
    ],
    ["Arrow IPC", "proposed", "Spreadsheet input.", undefined],
    [
      "Custom binary formats",
      "research",
      "Speed against a format to maintain.",
    ],
    [
      "Compression algorithm and level",
      "existing",
      "The writers use Zstandard; levels are a parameter to sweep.",
      [src("src/persistence/parquet/trade_writer.rs")],
    ],
    [
      "Row group and file sizes",
      "proposed",
      "Exposed as benchmark overrides.",
      undefined,
    ],
    ["Read-ahead and buffered I/O", "proposed", "Buffer sizes and prefetch."],
    [
      "Memory-mapped I/O",
      "research",
      "Compare against buffered reads on the same files.",
    ],
    [
      "Parallel decoding and encoding",
      "existing",
      "Parallel conversion and validation paths.",
      [src("src/convert/execution/trades/parallel.rs")],
    ],
    [
      "Intermediate datasets and materialization",
      "proposed",
      "Reuse across runs with invalidation.",
      undefined,
      "execution/parameter-sweeps",
    ],
  ]),
  ...group("hardware", [
    ["Scalar CPU kernels", "proposed", "The reference backend."],
    [
      "SIMD kernels",
      "proposed",
      "Autovectorization first, explicit intrinsics only where measured.",
      undefined,
      "benchmarking/cpu-and-gpu",
    ],
    [
      "Multithreaded CPU",
      "existing",
      "A scheduler choice combined with a kernel choice.",
      [src("src/normalize/scheduler.rs")],
    ],
    [
      "GPU execution",
      "research",
      "Experiment only, against an optimized multicore baseline.",
      undefined,
      "execution/gpu",
    ],
    [
      "Hybrid CPU and GPU",
      "research",
      "State on the CPU, wide reductions on the device.",
    ],
    [
      "Host and device transfers",
      "research",
      "Counted in every GPU measurement.",
    ],
    [
      "GPU batch size and launch overhead",
      "research",
      "Determines the break-even input size.",
    ],
    [
      "GPU memory and pinned buffers",
      "research",
      "Capacity and transfer bandwidth.",
    ],
    [
      "Overlapped computation and transfer",
      "research",
      "Pipelining across batches.",
    ],
  ]),
];
