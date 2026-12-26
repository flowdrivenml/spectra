// The search space of the worked example, its compatibility rules and a
// proposed memory estimate used by the calculator.
import type { Config, Constraint, Parameter } from "./optimize";

export const spaceParameters: Parameter[] = [
  { name: "scheduler", values: ["sequential", "rayon", "dedicated_workers"] },
  { name: "workers", values: [1, 2, 4, 8, 12, 16] },
  { name: "batch_size", values: [256, 1024, 4096, 16384, 65536] },
  {
    name: "queue",
    values: [64, 256, 1024, 4096, 16384],
    active: (c) => c.scheduler === "dedicated_workers",
  },
  { name: "orderbook", values: ["btree", "dense_ladder", "hybrid"] },
  { name: "event_layout", values: ["aos", "soa", "columnar"] },
  { name: "compression", values: ["none", "lz4", "zstd"] },
  { name: "fusion", values: [true, false] },
];

/** Optional additions that show conditional parameters. */
export const extras: Parameter[] = [
  {
    name: "zstd_level",
    values: [1, 3, 9, 19],
    active: (c) => c.compression === "zstd",
  },
  { name: "backend", values: ["cpu", "gpu"] },
  {
    name: "gpu_chunk",
    values: [16384, 65536, 262144],
    active: (c) => c.backend === "gpu",
  },
];

export interface Rules {
  sequential: boolean;
  queue: boolean;
  ladder: boolean;
  budgetGib: number;
}

const EVENT_BYTES = 48;
const BUFFERS = 4;

export const estimatedBytes = Object.assign(
  (c: Config) =>
    Number(c.batch_size) *
    EVENT_BYTES *
    (Number(c.workers) * BUFFERS + Number(c.queue ?? 0)),
  { formula: "batch_size × 48 B × (4 × workers + queue)" },
);

export function spaceConstraints(rules: Rules): Constraint[] {
  const list: (Constraint | false)[] = [
    rules.sequential && {
      id: "sequential",
      ok: (c) => c.scheduler !== "sequential" || c.workers === 1,
    },
    rules.ladder && {
      id: "ladder",
      ok: (c) => c.orderbook !== "dense_ladder",
    },
    rules.budgetGib > 0 && {
      id: "memory",
      ok: (c) => estimatedBytes(c) <= rules.budgetGib * 2 ** 30,
    },
  ];
  return list.filter((c) => c !== false);
}
