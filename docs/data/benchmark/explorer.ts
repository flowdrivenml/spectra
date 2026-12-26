// ILLUSTRATIVE DATA. Every number here comes from the invented cost model
// below, not from a measurement. No Spectra engine exists to be measured.
//
// Model (all constants invented):
// - per-event stage costs in ns for decode, layout conversion, book update,
//   feature calculation, materialization and scheduler dispatch;
// - parallel speedup S(w) = p / (1 + s(p-1) + k p(p-1)), the form of the
//   Universal Scalability Law, with p = min(w,8) + 0.25 max(0, w-8);
// - the book stage cannot speed up beyond 0.75 x instruments;
// - p99 = batch fill time + tail factor x batch processing time;
// - memory = base + books + batch buffers + queue + GPU staging;
// - a deterministic +-3 % perturbation derived from the configuration.
import type {
  Config,
  Dataset,
  Metrics,
  Result,
} from "../../lib/benchmark/optimize";

export const choices = {
  orderbook: ["btree", "dense_ladder", "hybrid"],
  layout: ["aos", "soa", "columnar"],
  scheduler: ["sequential", "rayon", "dedicated"],
  backend: ["scalar", "simd", "gpu"],
  workers: [1, 2, 4, 8, 16],
  batch: [256, 1024, 4096, 16384, 65536],
  queue: [16, 64, 256, 1024],
} as const;
export type Key = keyof typeof choices;
export const components = [
  "orderbook",
  "layout",
  "scheduler",
  "backend",
] as const;

export interface Workload {
  id: string;
  label: string;
  instruments: number;
  depth: number;
  states: number;
  /** Peak arrival rate assumed by the latency model, events per second. */
  arrival: number;
  events: number;
}
export const workloads: Workload[] = [
  {
    id: "deep-book",
    label: "Deep books, many feature states (synthetic)",
    instruments: 8,
    depth: 1000,
    states: 512,
    arrival: 2e6,
    events: 200e6,
  },
  {
    id: "many-symbols",
    label: "Many shallow books, few states (synthetic)",
    instruments: 64,
    depth: 50,
    states: 64,
    arrival: 5e6,
    events: 200e6,
  },
];
export const hardware =
  "Hypothetical host: 8 cores, 16 threads, 32 GiB, one GPU";
export const MEMORY_BUDGET_MIB = 4096;

export const baselineConfig: Config = {
  orderbook: "btree",
  layout: "aos",
  scheduler: "sequential",
  backend: "scalar",
  workers: 1,
  batch: 4096,
};

/** Drop parameters that do not exist for this scheduler. */
export function normalize(config: Config): Config {
  const c = { ...config };
  if (c.scheduler !== "dedicated") delete c.queue;
  else c.queue ??= 64;
  return c;
}
export const configKey = (c: Config) =>
  Object.keys(choices)
    .map((k) => c[k] ?? "-")
    .join("/");

export function violation(c: Config): string | undefined {
  if (c.scheduler === "sequential" && c.workers !== 1)
    return "Sequential execution requires exactly one worker";
}

const bytes: Record<string, number> = { aos: 64, soa: 48, columnar: 40 };

export function stageTimes(c: Config, w: Workload) {
  const workers = Number(c.workers);
  const batch = Number(c.batch);
  const layout = String(c.layout);
  const [sigma, kappa, dispatch] =
    c.scheduler === "rayon"
      ? [0.04, 0.001, 6000]
      : c.scheduler === "dedicated"
        ? [0.025, 0.002, 3000]
        : [0, 0, 200];
  const p = Math.min(workers, 8) + 0.25 * Math.max(0, workers - 8);
  const speedup = p / (1 + sigma * (p - 1) + kappa * p * (p - 1));
  const bookSpeedup = Math.min(speedup, 0.75 * w.instruments);
  const book =
    c.orderbook === "btree"
      ? 18 + 9 * Math.log2(w.depth)
      : c.orderbook === "dense_ladder"
        ? 22 + 0.004 * w.depth
        : 26 + 2 * Math.log2(w.depth);
  const vector = layout === "soa" ? 1 : layout === "columnar" ? 0.95 : 1.35;
  const features =
    c.backend === "scalar"
      ? w.states * 0.08 * vector
      : c.backend === "simd"
        ? w.states * 0.08 * (layout === "aos" ? 0.8 : 0.38 * vector)
        : 3 + w.states * 0.004 + 40_000 / batch;
  return {
    decode: (40 * { aos: 1, soa: 1.05, columnar: 0.85 }[layout]!) / speedup,
    convert: { aos: 4, soa: 9, columnar: 2 }[layout]! / speedup,
    book: book / bookSpeedup,
    features: c.backend === "gpu" ? features : features / speedup,
    materialize: 15 / speedup,
    dispatch: dispatch / batch,
  };
}
export type Stage = keyof ReturnType<typeof stageTimes>;

export function memoryMib(c: Config, w: Workload) {
  const books =
    c.orderbook === "btree"
      ? (w.instruments * w.depth * 192) / 2 ** 20
      : w.instruments * (c.orderbook === "dense_ladder" ? 24 : 2);
  const batchMib = (Number(c.batch) * bytes[String(c.layout)]) / 2 ** 20;
  return (
    120 +
    books +
    Number(c.workers) * batchMib * 8 +
    Number(c.queue ?? 0) * batchMib +
    (c.backend === "gpu" ? 512 : 0)
  );
}

/** FNV-1a mapped to [-1, 1): a repeatable stand-in for measurement noise. */
export function noise(seed: string) {
  let h = 0x811c9dc5;
  for (let i = 0; i < seed.length; i++)
    h = Math.imul(h ^ seed.charCodeAt(i), 0x01000193) >>> 0;
  return (h / 2 ** 32) * 2 - 1;
}

export function model(config: Config, w: Workload) {
  const c = normalize(config);
  const seed = w.id + configKey(c);
  const scale = 1 + 0.03 * noise(seed);
  const stages = Object.fromEntries(
    Object.entries(stageTimes(c, w)).map(([k, v]) => [k, v * scale]),
  ) as Record<Stage, number>;
  const total = Object.values(stages).reduce((a, b) => a + b, 0);
  const batch = Number(c.batch);
  const tail =
    c.scheduler === "rayon" ? 1.8 : c.scheduler === "dedicated" ? 1.3 : 1.1;
  const service = (batch * total) / 1000;
  const metrics: Metrics = {
    throughput: 1e9 / total,
    p99_us:
      ((batch / w.arrival) * 1e6 +
        tail * service +
        0.02 * Math.min(Number(c.queue ?? 0), 256) * service) *
      (1 + 0.03 * noise(seed + "p99")),
    memory_mib: memoryMib(c, w),
    core_seconds: total * Number(c.workers) * 1e-3,
  };
  return { metrics, stages };
}

/** One trial: constraint check, modelled execution, modelled verification. */
export function evaluate(config: Config, w: Workload, id: string): Result {
  const c = normalize(config);
  const fail = (status: Result["status"], reason: string): Result => ({
    id,
    status,
    reason,
    config: c,
  });
  const invalid = violation(c);
  if (invalid) return fail("invalid", invalid + "; not launched");
  if (memoryMib(c, w) > MEMORY_BUDGET_MIB)
    return fail(
      "oom",
      "Estimated memory above the " + MEMORY_BUDGET_MIB + " MiB trial budget",
    );
  if (c.scheduler === "dedicated" && c.queue === 16 && c.workers === 16)
    return fail(
      "timeout",
      "No progress within the time limit (modelled backpressure stall)",
    );
  if (c.backend === "gpu" && c.batch === 65536)
    return fail(
      "failed",
      "Correctness: a feature column is outside its declared tolerance (modelled)",
    );
  if (c.scheduler === "dedicated" && c.queue === 16 && c.batch === 65536)
    return fail(
      "failed",
      "Correctness: output has fewer rows than the reference, events were dropped (modelled)",
    );
  return { id, status: "ok", config: c, ...model(c, w) };
}

function random(seed: number) {
  // mulberry32
  return () => {
    let t = (seed = (seed + 0x6d2b79f5) | 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const TRIALS = 160;
export const RANDOM_TRIALS = 60;

/**
 * An illustrative study: the baseline, random sampling, then changes of one or
 * two parameters around the best throughput so far. Not Optuna and not TPE.
 */
export function study(w: Workload): Dataset {
  const next = random(w.id === "deep-book" ? 7 : 11);
  const pick = <T>(list: readonly T[]) =>
    list[Math.floor(next() * list.length)];
  const keys = Object.keys(choices) as Key[];
  const seen = new Set<string>();
  const results: Result[] = [];
  let incumbent: Result | undefined;
  const add = (config: Config) => {
    const c = normalize(config);
    const key = configKey(c);
    if (seen.has(key)) return;
    seen.add(key);
    let result = evaluate(c, w, "t" + String(results.length).padStart(3, "0"));
    // A cheap low-fidelity check stops clearly weak candidates early.
    if (
      results.length >= RANDOM_TRIALS &&
      result.metrics &&
      result.metrics.throughput < 0.4 * incumbent!.metrics!.throughput
    )
      result = {
        id: result.id,
        status: "pruned",
        reason: "Stopped after the small workload: under 40 % of the incumbent",
        config: c,
      };
    results.push(result);
    if (
      result.metrics &&
      (!incumbent || result.metrics.throughput > incumbent.metrics!.throughput)
    )
      incumbent = result;
  };
  add(baselineConfig);
  while (results.length < TRIALS) {
    const explore = results.length < RANDOM_TRIALS;
    const config: Config = explore
      ? Object.fromEntries(
          keys.map((k) => [k, pick<string | number>(choices[k])]),
        )
      : { ...incumbent!.config };
    if (explore) {
      // Most proposals respect the constraint; a few show its rejection.
      if (config.scheduler === "sequential" && next() < 0.7) config.workers = 1;
    } else {
      for (let n = next() < 0.5 ? 1 : 2; n > 0; n--) {
        const key = pick(keys);
        config[key] = pick<string | number>(choices[key]);
      }
    }
    add(config);
  }
  return {
    title: "Illustrative study",
    workload: w.label,
    hardware,
    results,
  };
}

/* Hypothetical project history. Multipliers apply from one version on. */
export const versions = [
  "v0.1",
  "v0.2",
  "v0.3",
  "v0.4",
  "v0.5",
  "v0.6",
  "v0.7",
  "v0.8",
] as const;
export const changes = [
  {
    at: 2,
    key: "orderbook",
    value: "hybrid",
    metric: "throughput",
    by: 1.12,
    note: "v0.3: faster hybrid book",
  },
  {
    at: 4,
    key: "orderbook",
    value: "hybrid",
    metric: "throughput",
    by: 0.84,
    note: "v0.5: hybrid book regression",
  },
  {
    at: 5,
    key: "orderbook",
    value: "hybrid",
    metric: "throughput",
    by: 1.19,
    note: "v0.6: regression fixed",
  },
  {
    at: 6,
    key: "layout",
    value: "soa",
    metric: "memory_mib",
    by: 1.25,
    note: "v0.7: larger SoA buffers",
  },
  {
    at: 3,
    key: "backend",
    value: "simd",
    metric: "throughput",
    by: 1.08,
    note: "v0.4: wider SIMD kernels",
  },
  {
    at: 7,
    key: "scheduler",
    value: "rayon",
    metric: "p99_us",
    by: 1.15,
    note: "v0.8: longer Rayon tail",
  },
] as const;

export const REPETITIONS = 5;

/** Five invented repetitions per version: median, lowest and highest. */
export function history(config: Config, w: Workload, metric: keyof Metrics) {
  const c = normalize(config);
  const base = model(c, w).metrics[metric];
  return versions.map((version, i) => {
    const factor = changes
      .filter((x) => x.metric === metric && i >= x.at && c[x.key] === x.value)
      .reduce((f, x) => f * x.by, 1);
    const samples = Array.from({ length: REPETITIONS }, (_, r) => {
      const jitter =
        metric === "memory_mib"
          ? 0
          : 0.02 * noise([version, r, metric, w.id, configKey(c)].join());
      return base * factor * (1 + jitter);
    }).sort((a, b) => a - b);
    return {
      version,
      median: samples[2],
      low: samples[0],
      high: samples[REPETITIONS - 1],
      notes: changes
        .filter(
          (x) => x.metric === metric && x.at === i && c[x.key] === x.value,
        )
        .map((x) => x.note),
    };
  });
}
