/**
 * The proposed execution strategies S0 to S5 as drawings and statements of
 * ownership. A description of the design, not a simulation of performance.
 */
import type { DiagramEdge, DiagramNode } from "@/components/diagrams/layout";

export type StrategyId = "S0" | "S1" | "S2" | "S3" | "S4" | "S5";

export const strategies: Record<
  StrategyId,
  { name: string; partitions: string[] }
> = {
  S0: { name: "Single-threaded sequential", partitions: ["none"] },
  S1: {
    name: "Instrument partitioning",
    partitions: ["instrument", "instrument and time range"],
  },
  S2: {
    name: "Feature-group partitioning",
    partitions: ["feature group", "feature group and instrument"],
  },
  S3: {
    name: "Parameter partitioning",
    partitions: ["parameter", "parameter and instrument"],
  },
  S4: {
    name: "Batched producer-consumer pipeline",
    partitions: ["instrument", "feature group"],
  },
  S5: { name: "Hybrid CPU and GPU", partitions: ["parameter", "instrument"] },
};

/** At most this many workers are drawn; the last box stands for the rest. */
export const DRAWN = 4;

export function describe(id: StrategyId, workers: number, partition: string) {
  const strategy = strategies[id];
  if (!strategy.partitions.includes(partition))
    partition = strategy.partitions[0];
  const count = id === "S0" ? 1 : Math.max(1, Math.floor(workers));
  const shown = Math.min(count, DRAWN);
  const nodes: Record<string, DiagramNode> = {};
  const edges: DiagramEdge[] = [];
  const range = partition === "instrument and time range";
  const tag = (i: number) =>
    i === shown - 1 && count > shown
      ? `Workers ${shown} to ${count}`
      : `Worker ${i + 1}`;
  const each = (draw: (i: number) => void) => {
    for (let i = 0; i < shown; i++) draw(i);
  };
  const facts = {
    state: "",
    movement: "",
    synchronization: "",
    limit: "",
  };

  if (id === "S0") {
    nodes.input = { label: "Ordered input" };
    nodes.work = {
      label: "Book, clocks, all features",
      tag: "One thread",
      summary: "Takes each event through every stage before the next.",
    };
    nodes.out = { label: "Output" };
    edges.push(["input", "work"], ["work", "out"]);
    facts.state = "One owner for all state.";
    facts.movement = "Events stay on one core.";
    facts.synchronization = "None.";
    facts.limit = "The capacity of one core. This is the reference plan.";
  }

  if (id === "S1") {
    if (range) {
      nodes.pre = {
        label: "Pre-pass: state checkpoints",
        summary:
          "A sequential pass that records the exact state at each time cut.",
      };
    }
    each((i) => {
      nodes["in" + i] = { label: range ? "Time range" : "Own instruments" };
      nodes["w" + i] = {
        label: "Book, clocks, features",
        tag: tag(i),
        summary: "Owns every state of its partition from input to output.",
      };
      nodes["out" + i] = { label: "Own output part" };
      if (range) edges.push(["pre", "in" + i, undefined, true]);
      edges.push(["in" + i, "w" + i], ["w" + i, "out" + i]);
    });
    facts.state = range
      ? "Each worker owns the state of one time range, restored from a checkpoint."
      : "Each worker owns all state of its instruments.";
    facts.movement = "Every event is read and processed by its owner only.";
    facts.synchronization = range
      ? "Once: ranges start after their checkpoints exist."
      : "Start and end of the run.";
    facts.limit = range
      ? "The sequential pre-pass, and the cost of exact checkpoints."
      : "Skew: the busiest instrument sets the finish time.";
  }

  if (id === "S2" || id === "S3") {
    const parameter = id === "S3";
    const joint = partition.endsWith("instrument");
    nodes.input = {
      label: joint
        ? "Immutable batches by instrument"
        : parameter
          ? "Shared series and boundaries"
          : "Immutable event batches",
    };
    nodes.out = { label: "Join by sample id" };
    each((i) => {
      nodes["w" + i] = {
        label: parameter ? "Own parameter block" : "Book and own feature group",
        tag: tag(i),
        summary: parameter
          ? "Updates a contiguous array of parameter states in one loop."
          : "Keeps its own copy of the upstream state its features need.",
      };
      edges.push(
        ["input", "w" + i, undefined, true],
        ["w" + i, "out", undefined, true],
      );
    });
    facts.state = parameter
      ? "Each worker owns a block of parameter states."
      : "Each worker owns its feature states and a replica of the book.";
    facts.movement =
      (joint
        ? "Workers also divide the instruments. "
        : "All workers read the same immutable input. ") +
      "Results move to the join once per batch.";
    facts.synchronization =
      "Per batch: release of shared input and ordered assembly.";
    facts.limit = parameter
      ? "State memory and memory bandwidth."
      : "Duplicated upstream work, and the most expensive group.";
  }

  if (id === "S4") {
    const byGroup = partition === "feature group";
    nodes.input = { label: "Producer: decode and order" };
    nodes.out = { label: "Writer: ordered output" };
    each((i) => {
      nodes["w" + i] = {
        label: byGroup ? "Consumer: feature group" : "Consumer: instruments",
        tag: tag(i),
        summary: "Takes whole batches from a bounded queue.",
      };
      edges.push(
        ["input", "w" + i, undefined, true],
        ["w" + i, "out", undefined, true],
      );
    });
    facts.state = byGroup
      ? "Consumers own feature states, with a book replica each where needed."
      : "Each consumer owns all state of its instruments.";
    facts.movement = "Every batch crosses two bounded queues.";
    facts.synchronization =
      "Two queue operations per batch; a full queue stops the producer.";
    facts.limit = "The producer, the writer or the slowest consumer.";
  }

  if (id === "S5") {
    const chains = partition === "instrument";
    nodes.input = { label: "Ordered input" };
    nodes.gpu = {
      label: chains
        ? "GPU: independent instruments"
        : "GPU: many parameter states",
      summary:
        "Each sequential chain stays in order; only independent chains run side by side.",
    };
    nodes.join = { label: "CPU: validate and assemble" };
    nodes.out = { label: "Output" };
    each((i) => {
      nodes["w" + i] = {
        label: "Decode and build columns",
        tag: tag(i),
      };
      edges.push(["input", "w" + i], ["w" + i, "gpu", undefined, true]);
    });
    edges.push(["gpu", "join", undefined, true], ["join", "out"]);
    facts.state = chains
      ? "CPU workers prepare data; the device holds per-instrument state."
      : "CPU workers own the books; the device holds parameter states.";
    facts.movement =
      "Batches are copied to the device and results are copied back.";
    facts.synchronization = "Per batch: submission and completion.";
    facts.limit =
      "Transfer and launch cost, device memory and reduction order.";
  }

  return { nodes, edges, partition, count, ...facts };
}
