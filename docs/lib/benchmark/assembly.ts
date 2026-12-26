// Proposed compatibility rules for assembling one pipeline variant. They are
// qualitative: nothing here predicts performance.

export type SlotId = "book" | "layout" | "scheduler" | "backend";

export type Option = {
  id: string;
  label: string;
  /** Where the implementation comes from today. */
  origin: "existing code" | "proposed" | "research";
  note: string;
};

export type Slot = {
  label: string;
  /** How the choice reaches the hot path. */
  binding: "compile-time" | "run-time";
  /** The first option is the reference implementation. */
  options: Option[];
};

export const slots: Record<SlotId, Slot> = {
  book: {
    label: "Order book",
    binding: "compile-time",
    options: [
      {
        id: "btree",
        label: "BTreeMap",
        origin: "existing code",
        note: "Ordered tree; no price bounds.",
      },
      {
        id: "dense",
        label: "Dense ladder",
        origin: "existing code",
        note: "One slot per tick inside a fixed grid.",
      },
      {
        id: "sorted",
        label: "Sorted vector",
        origin: "existing code",
        note: "Contiguous levels, fixed capacity.",
      },
      {
        id: "sparse",
        label: "Sparse paged ladder",
        origin: "proposed",
        note: "Tick pages allocated on demand.",
      },
      {
        id: "hybrid",
        label: "Hybrid ladder and tree",
        origin: "proposed",
        note: "Dense near the touch, tree elsewhere.",
      },
    ],
  },
  layout: {
    label: "Event layout",
    binding: "compile-time",
    options: [
      {
        id: "aos",
        label: "Array of structures",
        origin: "existing code",
        note: "One struct per event.",
      },
      {
        id: "soa",
        label: "Structure of arrays",
        origin: "proposed",
        note: "One array per field.",
      },
      {
        id: "arrow",
        label: "Arrow-compatible batches",
        origin: "proposed",
        note: "Columnar buffers with a declared schema.",
      },
    ],
  },
  scheduler: {
    label: "Scheduler",
    binding: "run-time",
    options: [
      {
        id: "sequential",
        label: "Sequential",
        origin: "proposed",
        note: "One thread, the reference order.",
      },
      {
        id: "static",
        label: "Static partition",
        origin: "proposed",
        note: "Fixed assignment before the run.",
      },
      {
        id: "stealing",
        label: "Work stealing",
        origin: "proposed",
        note: "For example Rayon.",
      },
      {
        id: "dedicated",
        label: "Dedicated workers",
        origin: "proposed",
        note: "Long-lived threads and bounded queues.",
      },
      {
        id: "cost",
        label: "Cost-aware",
        origin: "proposed",
        note: "Grouping from measured costs.",
      },
    ],
  },
  backend: {
    label: "Feature backend",
    binding: "compile-time",
    options: [
      {
        id: "scalar",
        label: "Scalar CPU",
        origin: "proposed",
        note: "Plain loops.",
      },
      {
        id: "simd",
        label: "Vectorized CPU",
        origin: "proposed",
        note: "Vector kernels over contiguous fields.",
      },
      {
        id: "gpu",
        label: "GPU",
        origin: "research",
        note: "Batch kernels on a device.",
      },
    ],
  },
};

export type Choice = Record<SlotId, string>;
export type Conditions = {
  /** Prices can move outside any grid chosen in advance. */
  unbounded: boolean;
  /** The workload holds many instruments rather than one. */
  instruments: boolean;
  /** Outputs must equal the reference bit for bit. */
  exact: boolean;
};

export const slotIds = Object.keys(slots) as SlotId[];
export const reference = Object.fromEntries(
  slotIds.map((id) => [id, slots[id].options[0].id]),
) as Choice;

export type Issue = { level: "error" | "warning" | "note"; text: string };
export type Stage = {
  id: string;
  label: string;
  detail: string;
  changed: boolean;
};

const label = (slot: SlotId, choice: Choice) =>
  slots[slot].options.find((o) => o.id === choice[slot])!.label;

export function assemble(choice: Choice, when: Conditions) {
  const { book, layout, scheduler, backend } = choice;
  const changed = (slot: SlotId) => choice[slot] !== reference[slot];
  const adapter = backend !== "scalar" && layout === "aos";
  const issues: Issue[] = [];
  const add = (level: Issue["level"], text: string) =>
    issues.push({ level, text });

  if (book === "dense" && when.unbounded)
    add(
      "error",
      "A dense ladder cannot store prices outside its grid, so the book stops being faithful. Use a structure without bounds, or make the price band a checked precondition of the workload.",
    );
  if (book === "sorted" && when.unbounded)
    add(
      "warning",
      "A fixed-capacity vector must reject or report updates beyond its capacity. The workload has to state the capacity it needs.",
    );
  if (book === "dense" || book === "hybrid")
    add(
      "note",
      "Needs tick size and price bounds from versioned instrument metadata.",
    );
  if (book === "hybrid")
    add(
      "note",
      "Moving the dense window must not change any observable state; test recentring explicitly.",
    );
  if (adapter)
    add(
      "warning",
      "Array-of-structures input needs a transposition into contiguous columns before the kernels. It is part of the pipeline and of the measurement.",
    );
  if (backend === "gpu") {
    add(
      "note",
      "Order book reconstruction stays on the CPU: it is a sequential state machine. Only batch kernels move to the device.",
    );
    if (when.exact)
      add(
        "error",
        "A device reduction does not reproduce the order of CPU floating-point additions, so bitwise equality cannot be promised. Declare a tolerance per output or keep the CPU kernel.",
      );
    if (scheduler === "stealing")
      add(
        "warning",
        "Blocking on a device inside a shared work-stealing pool stalls other tasks. Give the device its own submission thread.",
      );
  }
  if (backend === "simd" && when.exact)
    add(
      "warning",
      "Vector reductions reassociate floating-point additions. Allowed only for integer arithmetic, or when the reference definition fixes the same reduction order.",
    );
  if (scheduler !== "sequential" && !when.instruments)
    add(
      "warning",
      "With one instrument the book is still updated sequentially. Only independent feature groups and parameter states can run in parallel.",
    );
  if (scheduler === "static" && when.instruments)
    add(
      "warning",
      "Uneven instrument activity can leave workers of a fixed partition idle.",
    );
  if (scheduler === "cost")
    add(
      "warning",
      "Needs a cost profile measured on the same hardware and workload class; without one there is nothing to balance.",
    );
  if (layout === "arrow")
    add(
      "note",
      "Prices must arrive as exact ticks or decimals; converting floating-point prices is a checked step, not a cast.",
    );

  const stages: Stage[] = [
    {
      id: "decode",
      label: "Decode",
      detail: "Source into " + label("layout", choice).toLowerCase(),
      changed: changed("layout"),
    },
    {
      id: "book",
      label: "Order book",
      detail: label("book", choice),
      changed: changed("book"),
    },
    {
      id: "sampling",
      label: "Sampling",
      detail: "Reads " + label("layout", choice).toLowerCase(),
      changed: changed("layout"),
    },
    ...(adapter
      ? [
          {
            id: "adapter",
            label: "Transpose",
            detail: "Rows to columns",
            changed: true,
          },
        ]
      : []),
    {
      id: "features",
      label: "Feature kernels",
      detail: label("backend", choice),
      changed: changed("backend") || changed("layout"),
    },
    {
      id: "output",
      label: "Output",
      detail: "Same schema in every variant",
      changed: false,
    },
  ];

  const rerun: string[] = [];
  if (changed("book"))
    rerun.push(
      "Order book conformance suite and state digests against the BTreeMap reference.",
    );
  if (changed("layout"))
    rerun.push(
      "Canonical event round trip, and every stage that reads batches.",
    );
  if (changed("scheduler"))
    rerun.push("Worker-count and batch-size invariance.");
  if (changed("backend"))
    rerun.push(
      "Numerical comparison under the declared policy of each output.",
    );
  if (rerun.length)
    rerun.push(
      "Pipeline benchmark: results of isolated components do not add up.",
    );

  const rebuild = slotIds.filter(
    (id) => changed(id) && slots[id].binding === "compile-time",
  );

  return {
    stages,
    issues,
    rerun,
    rebuild: rebuild.map((id) => slots[id].label),
    valid: !issues.some((i) => i.level === "error"),
    scheduler: label("scheduler", choice),
    schedulerChanged: changed("scheduler"),
  };
}
