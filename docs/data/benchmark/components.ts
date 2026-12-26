// Benchmarkable dimensions of the proposed engine. The comparison matrix is
// generated from this file. "existing" means code exists in the linked
// repository, never that it exists in Spectra or has been measured there.
import { sourceUrl } from "@/data/components";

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

const ft = (path: string): Source => ({
  label: "FinThesis " + path.split("/").slice(-2).join("/"),
  href: sourceUrl("finthesis", path)!,
});
const tox = (path: string): Source => ({
  label: "Toxicflow " + path,
  href: sourceUrl("toxicflow", path)!,
});

const research = "engine/src/research/";
const shared = "engine/src/shared/";
const lab = "engine/src/lab/";
const books = research + "books/src/";
const bars = research + "spectra/src/lib.rs";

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

const prototype =
  "A prototype exists in FinThesis; its definition must be checked against the specification before any comparison.";
const specified = "Specified in the sampling catalogue; no engine code.";
const experimental = "Experimental construction; definition may still change.";

export const benchComponents: BenchComponent[] = [
  ...group("data", [
    [
      "Trade and depth parsing",
      "existing",
      "Venue formats into typed rows.",
      [ft(research + "parsing/trades/src/json.rs")],
    ],
    [
      "CSV decoding",
      "existing",
      "Compare allocation per record and field selection.",
      [ft(shared + "io/decode/csv.rs")],
    ],
    [
      "JSON decoding",
      "existing",
      "Line-delimited reader with a reused buffer.",
      [ft(shared + "io/source/jsonl.rs")],
    ],
    [
      "Binary decoding",
      "existing",
      "Simple Binary Encoding trade messages.",
      [ft(research + "parsing/trades/src/sbe.rs")],
    ],
    [
      "Decompression",
      "existing",
      "gzip and ZIP sources; report compressed and decoded bytes separately.",
      [ft(shared + "io/source/gzip.rs"), ft(shared + "io/source/zip.rs")],
    ],
    [
      "Normalization",
      "existing",
      "The workload of the FinThesis benchmark harness.",
      [ft(lab + "normalize/scheduler.rs")],
    ],
    [
      "Timestamp conversion",
      "existing",
      "Encodings to nanoseconds.",
      [ft(shared + "normalization/timestamp.rs")],
    ],
    [
      "Fixed-point conversion",
      "existing",
      "Decimal, fixed-point and integer-tick decoders share one contract.",
      [
        ft(research + "numerical/src/lib.rs"),
        ft(research + "numerical/benches/decode.rs"),
      ],
    ],
    [
      "Instrument metadata resolution",
      "existing",
      "Lookup cost matters when done per message.",
      [ft(shared + "io/instrument.rs")],
    ],
    [
      "Event merging",
      "existing",
      "K-way merge of ordered sources.",
      [ft(shared + "merge/kway.rs")],
      "foundations/finthesis-merge",
    ],
    [
      "Event ordering",
      "existing",
      "The tie-break rule is part of the result.",
      [ft(lab + "normalize/worker/ordering.rs")],
    ],
    [
      "Integrity validation",
      "existing",
      "Cost of checks, never an option to remove them silently.",
      [ft(lab + "normalize/worker/integrity.rs")],
      "foundations/finthesis-integrity",
    ],
    [
      "Deduplication",
      "existing",
      "Trade reconciliation and redelivery handling.",
      [
        ft(lab + "normalize/reconcile.rs"),
        tox("tests/duplicate_redelivery.rs"),
      ],
    ],
    [
      "Snapshot handling",
      "existing",
      "Checkpoints and snapshot merges.",
      [ft(lab + "merge/depth/checkpoint.rs"), tox("src/booksync.rs")],
    ],
    [
      "Order book reconstruction",
      "existing",
      "See the order book domain for storage choices.",
      [tox("src/replay.rs"), ft(books + "lib.rs")],
    ],
    [
      "Output conversion",
      "existing",
      "FinThesis reports materialization and publication separately.",
      [ft(lab + "convert/execution/trades/parallel.rs")],
    ],
  ]),
  ...group("representation", [
    [
      "Array of structures",
      "existing",
      "Plain Rust structs per event.",
      [tox("src/metrics.rs")],
    ],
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
      [ft(shared + "persistence/parquet/trade_writer.rs")],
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
      "existing",
      "Depth messages with a variable number of levels.",
      [ft(research + "depth/src/lib.rs")],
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
      [ft(lab + "merge/output/writers/unified_timeline.rs")],
    ],
    ["Batch sizes", "draft", "Sweep, for example 4 Ki to 256 Ki events."],
    [
      "Numeric representations",
      "existing",
      "Integer ticks, fixed point, decimal, f64.",
      [ft(research + "numerical/src/lib.rs"), tox("src/orderbook.rs")],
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
      "existing",
      "General reference structure; logarithmic updates.",
      [tox("src/orderbook.rs"), ft(books + "sparse.rs")],
    ],
    [
      "Dense price ladder",
      "existing",
      "Constant-time indexing inside a fixed grid; rejects or counts prices outside it.",
      [ft(books + "dense.rs"), tox("src/orderbook.rs")],
    ],
    [
      "Sparse (paged) price ladder",
      "proposed",
      "Allocate pages of ticks on demand.",
    ],
    [
      "Sorted vectors",
      "existing",
      "Contiguous; insertion shifts elements.",
      [ft(books + "sparse.rs")],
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
    sampling("Time bars", "time-bars", "existing", "Fixed time intervals.", [
      ft(bars),
      tox("src/robustness.rs"),
    ]),
    sampling("Tick bars", "tick-bars", "existing", prototype, [ft(bars)]),
    sampling(
      "Volume bars",
      "volume-bars",
      "existing",
      "Prototype bars and Toxicflow volume buckets; bucket splitting rules differ.",
      [ft(bars), tox("src/metrics.rs")],
    ),
    sampling("Dollar bars", "dollar-bars", "existing", prototype, [ft(bars)]),
    sampling(
      "Tick imbalance bars",
      "tick-imbalance-bars",
      "existing",
      prototype,
      [ft(bars)],
    ),
    sampling(
      "Volume imbalance bars",
      "volume-imbalance-bars",
      "existing",
      prototype,
      [ft(bars)],
    ),
    sampling(
      "Dollar imbalance bars",
      "dollar-imbalance-bars",
      "existing",
      prototype,
      [ft(bars)],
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
    [
      "Rolling windows",
      "existing",
      "Rolling sums with add and remove.",
      [tox("src/metrics.rs")],
    ],
    [
      "Moving averages",
      "draft",
      "Including EWMA families.",
      undefined,
      "features/statistical-operators",
    ],
    [
      "Variance and covariance estimators",
      "existing",
      "Rolling sufficient statistics; recomputation from the window is the check.",
      [tox("src/metrics.rs")],
    ],
    [
      "Order flow imbalance",
      "existing",
      "Event contributions and bar sums.",
      [tox("src/metrics.rs")],
      "features/order-flow/order-flow-imbalance",
    ],
    [
      "VPIN",
      "existing",
      "Batch and incremental forms.",
      [tox("src/metrics.rs")],
      "features/toxicity/vpin",
    ],
    [
      "Kyle's lambda",
      "existing",
      "Rolling regression and a robust variant.",
      [tox("src/metrics.rs"), tox("src/robustness.rs")],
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
      "existing",
      "Ladder and footprint views.",
      [ft(research + "spectra/src/spatial.rs")],
      "features/spatial",
    ],
    [
      "Arrival intensity",
      "existing",
      "Exact counts over time.",
      [ft(research + "spectra/src/intensity.rs")],
    ],
    [
      "Shared intermediates",
      "proposed",
      "Compute once, or recompute when cheaper.",
      undefined,
      "execution/parameter-sweeps",
    ],
    [
      "Incremental statistics",
      "existing",
      "Constant work per update; drift against recomputation must be tested.",
      [tox("src/metrics.rs")],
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
      [ft(lab + "normalize/scheduler.rs")],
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
      "existing",
      "Worker counts are swept by the FinThesis harness.",
      [ft(lab + "normalize/benchmark/plan.rs")],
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
      "existing",
      "The dense book reserves its grid and scratch at construction.",
      [ft(books + "dense.rs")],
    ],
    [
      "Buffer reuse",
      "existing",
      "Decoder buffers kept across records.",
      [ft(shared + "io/source/jsonl.rs")],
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
      [ft(shared + "historical/budget.rs")],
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
        ft(shared + "persistence/parquet/trade_writer.rs"),
        ft(shared + "persistence/parquet/depth_writer.rs"),
      ],
    ],
    [
      "Arrow IPC",
      "existing",
      "Readable input of the FinThesis cleaning tool.",
      [ft(lab + "clean/records.rs")],
    ],
    [
      "Custom binary formats",
      "research",
      "Speed against a format to maintain.",
    ],
    [
      "Compression algorithm and level",
      "existing",
      "FinThesis writers use Zstandard; levels are a parameter to sweep.",
      [ft(shared + "persistence/parquet/trade_writer.rs")],
    ],
    [
      "Row group and file sizes",
      "existing",
      "Exposed as benchmark overrides.",
      [ft(lab + "normalize/benchmark/plan.rs")],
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
      [ft(lab + "convert/execution/trades/parallel.rs")],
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
      [ft(lab + "normalize/scheduler.rs")],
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
