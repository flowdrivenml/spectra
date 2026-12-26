// Logic behind the canonical-architecture demonstrations. Every size here is an
// estimate computed from stated widths and alignments, never a measured
// Rust layout.

export type Field = { name: string; size: number; align: number };

/** Assumed widths on a 64-bit target. */
export const numbers = {
  decimal: {
    label: "Decimal (rust_decimal)",
    size: 16,
    align: 4,
    exact: true,
  },
  i32: { label: "i32 scaled or ticks", size: 4, align: 4, exact: true },
  i64: { label: "i64 scaled or ticks", size: 8, align: 8, exact: true },
  i128: { label: "i128 scaled or ticks", size: 16, align: 16, exact: true },
  f64: { label: "f64 (approximate)", size: 8, align: 8, exact: false },
} as const;
export type NumberKind = keyof typeof numbers;

export const metadata = {
  none: { label: "None (bound stream context)", fields: [] as Field[] },
  sequence: {
    label: "Sequence only",
    fields: [{ name: "sequence", size: 8, align: 8 }],
  },
  identity: {
    label: "Trade id and sequence",
    fields: [
      { name: "trade_id", size: 8, align: 8 },
      { name: "sequence", size: 8, align: 8 },
    ],
  },
  full: {
    label: "Full (ids, instrument, receipt time, position)",
    fields: [
      { name: "trade_id", size: 8, align: 8 },
      { name: "sequence", size: 8, align: 8 },
      { name: "received_ns", size: 8, align: 8 },
      { name: "source_ordinal", size: 8, align: 8 },
      { name: "instrument_id", size: 4, align: 4 },
      { name: "flags", size: 1, align: 1 },
    ],
  },
} as const;
export type MetadataKind = keyof typeof metadata;

export const layouts = {
  aos: "Array of structures (declared order)",
  packed: "Array of structures (reordered by alignment)",
  soa: "Structure of arrays",
  aosoa: "Array of structures of arrays (8 lanes)",
  columnar: "Columnar batch, Arrow-like",
} as const;
export type LayoutKind = keyof typeof layouts;

export type RecordShape = {
  price: NumberKind;
  quantity: NumberKind;
  time: "i64" | "i128";
  metadata: MetadataKind;
};

export function fields({
  price,
  quantity,
  time,
  metadata: policy,
}: RecordShape): Field[] {
  return [
    { name: "side", size: 1, align: 1 },
    { name: "time_ns", ...numbers[time] },
    { name: "price", ...numbers[price] },
    { name: "quantity", ...numbers[quantity] },
    ...metadata[policy].fields,
  ].map(({ name, size, align }) => ({ name, size, align }));
}

const up = (n: number, align: number) => Math.ceil(n / align) * align;

export type Cell = { name: string; bytes: number };

/** One structure with fields placed in the given order. */
export function structure(list: Field[]) {
  const cells: Cell[] = [];
  let offset = 0;
  for (const f of list) {
    const start = up(offset, f.align);
    if (start > offset) cells.push({ name: "padding", bytes: start - offset });
    cells.push({ name: f.name, bytes: f.size });
    offset = start + f.size;
  }
  const size = up(offset, Math.max(1, ...list.map((f) => f.align)));
  if (size > offset) cells.push({ name: "padding", bytes: size - offset });
  return { cells, size };
}

export const COLUMN_ALIGN = 64;
export const LANES = 8;

export function estimate(
  shape: RecordShape,
  layout: LayoutKind,
  count: number,
) {
  const list = fields(shape);
  const logical = list.reduce((sum, f) => sum + f.size, 0);
  const meta = metadata[shape.metadata].fields.reduce(
    (sum, f: Field) => sum + f.size,
    0,
  );
  let total: number;
  let segments: Cell[];
  if (layout === "aos" || layout === "packed") {
    const order =
      layout === "packed" ? [...list].sort((a, b) => b.align - a.align) : list;
    const one = structure(order);
    total = one.size * count;
    segments = Array.from(
      { length: Math.min(count, 3) },
      () => one.cells,
    ).flat();
  } else if (layout === "soa" || layout === "columnar") {
    // Columnar adds buffer padding to 64 bytes. No validity bitmaps: the
    // fields shown are all required.
    const align = layout === "columnar" ? COLUMN_ALIGN : 1;
    const columns = list.map((f) => ({
      name: f.name,
      bytes: up(f.size * count, Math.max(align, f.align)),
    }));
    total = columns.reduce((sum, c) => sum + c.bytes, 0);
    segments = list.flatMap((f) =>
      Array.from({ length: Math.min(count, 4) }, () => ({
        name: f.name,
        bytes: f.size,
      })),
    );
  } else {
    const block = structure(list.map((f) => ({ ...f, size: f.size * LANES })));
    total = block.size * Math.ceil(count / LANES);
    segments = block.cells;
  }
  return {
    total,
    perRecord: count ? total / count : 0,
    logical,
    overhead: total - logical * count,
    metadata: meta * count,
    segments,
  };
}

export type Choices = {
  price: NumberKind;
  quantity: NumberKind;
  accumulator: "i64" | "i128" | "decimal" | "f64";
  metadata: MetadataKind;
  layout: "owned" | "borrowed" | "columnar" | "preallocated";
  execution: "runtime" | "static";
};
export type Needs = {
  exact: boolean;
  dedup: boolean;
  continuity: boolean;
  audit: boolean;
  crossInstrument: boolean;
  persist: boolean;
};
export type Finding = { level: "rejected" | "warning" | "note"; text: string };

/** Compatibility of a combination with what the computation declares. */
export function check(c: Choices, n: Needs): Finding[] {
  const found: Finding[] = [];
  const add = (level: Finding["level"], text: string) =>
    found.push({ level, text });
  const float =
    !numbers[c.price].exact ||
    !numbers[c.quantity].exact ||
    c.accumulator === "f64";
  if (float && n.exact)
    add("rejected", "Binary floating point cannot meet an exact requirement.");
  else if (float)
    add(
      "warning",
      "Approximate output: a tolerance and reduction order must be declared.",
    );
  if (n.dedup && !["identity", "full"].includes(c.metadata))
    add("rejected", "Deduplication needs trade identifiers.");
  if (n.continuity && c.metadata === "none")
    add("rejected", "Continuity checks need sequence numbers.");
  if (n.audit && c.metadata !== "full")
    add("rejected", "Audit needs source position and receipt time.");
  if (n.crossInstrument && c.metadata === "none")
    add(
      "warning",
      "With no per-event identity, the merge must supply a stream context per event.",
    );
  const scaled = [c.price, c.quantity].filter((k) => k !== "decimal");
  if (scaled.length && n.crossInstrument)
    add(
      "warning",
      "Integer units of different instruments need their own scales before they can be combined.",
    );
  if (c.price === "i32" || c.quantity === "i32")
    add(
      "warning",
      "i32 holds at most 2,147,483,647 units; the bound must be proven at initialization.",
    );
  if (
    c.accumulator === "i64" &&
    (c.price === "i64" || c.quantity === "i64" || c.price === "i128")
  )
    add(
      "rejected",
      "An i64 notional accumulator cannot hold a product of 64-bit inputs.",
    );
  else if (c.accumulator === "i64")
    add("warning", "Sums of products need a proven bound in i64.");
  if (
    (c.price === "i128" || c.quantity === "i128") &&
    c.accumulator !== "decimal"
  )
    add(
      "warning",
      "Products of i128 inputs can overflow i128; checks stay on.",
    );
  if (c.layout === "borrowed" && n.persist)
    add(
      "warning",
      "Borrowed views must be copied or encoded before their buffer is reused.",
    );
  if (c.layout === "columnar" && c.price === "decimal")
    add("note", "Decimal columns are exact but wide and not SIMD friendly.");
  if (c.execution === "static")
    add("note", "Changing a type then requires a different compiled build.");
  else
    add(
      "note",
      "Only combinations compiled into the executable can be chosen.",
    );
  return found;
}

export const profiles: Record<
  string,
  { label: string; choices: Choices; needs: Needs; intent: string }
> = {
  research: {
    label: "Research and inspection",
    intent: "Exact arithmetic, rich metadata, reproducible inspection.",
    choices: {
      price: "decimal",
      quantity: "decimal",
      accumulator: "decimal",
      metadata: "full",
      layout: "owned",
      execution: "runtime",
    },
    needs: {
      exact: true,
      dedup: true,
      continuity: true,
      audit: true,
      crossInstrument: true,
      persist: true,
    },
  },
  throughput: {
    label: "Historical throughput",
    intent: "Exact scaled integers, selected metadata, large columnar batches.",
    choices: {
      price: "i64",
      quantity: "i64",
      accumulator: "i128",
      metadata: "sequence",
      layout: "columnar",
      execution: "runtime",
    },
    needs: {
      exact: true,
      dedup: false,
      continuity: true,
      audit: false,
      crossInstrument: false,
      persist: true,
    },
  },
  latency: {
    label: "Incremental low latency",
    intent: "Compact types, bound context, preallocated, static dispatch.",
    choices: {
      price: "i64",
      quantity: "i64",
      accumulator: "i128",
      metadata: "sequence",
      layout: "preallocated",
      execution: "static",
    },
    needs: {
      exact: true,
      dedup: false,
      continuity: true,
      audit: false,
      crossInstrument: false,
      persist: false,
    },
  },
  memory: {
    label: "Memory constrained",
    intent: "Narrow types where bounds are proven, bounded state.",
    choices: {
      price: "i32",
      quantity: "i32",
      accumulator: "i128",
      metadata: "none",
      layout: "columnar",
      execution: "static",
    },
    needs: {
      exact: true,
      dedup: false,
      continuity: false,
      audit: false,
      crossInstrument: false,
      persist: false,
    },
  },
};
