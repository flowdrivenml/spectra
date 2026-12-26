// Arithmetic behind the data-oriented performance demonstrations. Everything
// here is computed from stated widths and counts, never measured.
import { fields, LANES, structure, type Field } from "./canonical";

export const LINE = 64;
export const RECORDS = 1024;

export type ScanLayout = "aos" | "soa" | "aosoa";
export const scanLayouts: Record<ScanLayout, string> = {
  aos: "Array of structures",
  soa: "Structure of arrays",
  aosoa: `Array of structures of arrays (${LANES} lanes)`,
};

export const record: Field[] = fields({
  price: "i64",
  quantity: "i64",
  time: "i64",
  metadata: "sequence",
});

export type Span = {
  start: number;
  bytes: number;
  name: string;
  read: boolean;
};

/** Byte spans occupied by `count` records, including padding. */
export function spans(
  layout: ScanLayout,
  read: ReadonlySet<string>,
  count = RECORDS,
) {
  const out: Span[] = [];
  const add = (start: number, bytes: number, name: string) =>
    out.push({ start, bytes, name, read: read.has(name) });
  if (layout === "soa") {
    let base = 0;
    for (const f of record) {
      for (let i = 0; i < count; i++) add(base + i * f.size, f.size, f.name);
      base += Math.ceil((count * f.size) / LINE) * LINE;
    }
    return out;
  }
  const lanes = layout === "aosoa" ? LANES : 1;
  const block = structure(record.map((f) => ({ ...f, size: f.size * lanes })));
  for (let b = 0; b < Math.ceil(count / lanes); b++) {
    let offset = b * block.size;
    for (const cell of block.cells) {
      // Show each lane of a block separately.
      const parts = cell.name === "padding" ? 1 : lanes;
      for (let i = 0; i < parts; i++)
        add(offset + i * (cell.bytes / parts), cell.bytes / parts, cell.name);
      offset += cell.bytes;
    }
  }
  return out;
}

/** Distinct cache lines a sequential scan of the read fields touches. */
export function scan(layout: ScanLayout, read: ReadonlySet<string>) {
  const lines = new Set<number>();
  let useful = 0;
  for (const s of spans(layout, read)) {
    if (!s.read) continue;
    useful += s.bytes;
    const last = Math.floor((s.start + s.bytes - 1) / LINE);
    for (let l = Math.floor(s.start / LINE); l <= last; l++) lines.add(l);
  }
  const loaded = lines.size * LINE;
  return {
    lines: lines.size,
    loaded,
    useful,
    utilization: loaded ? useful / loaded : 0,
  };
}

export type BookKind = "tree" | "dense" | "fixed";
export const bookKinds: Record<BookKind, string> = {
  tree: "Tree, all active levels",
  dense: "Dense ladder over a price band",
  fixed: "Fixed depth, top N only",
};

export type Budget = {
  instruments: number;
  book: BookKind;
  /** Active levels per side (tree), slots per side (dense) or depth N. */
  levels: number;
  features: number;
  parameters: number;
  window: number;
  workers: number;
  batch: number;
  outstanding: number;
  outputRow: number;
};

/** Assumed bytes per object. They are inputs of the estimate, not layouts. */
export const assumed = {
  level: 16,
  treeFill: 0.7,
  featureState: 32,
  parameterState: 16,
  windowValue: 8,
  inputRecord: 40,
  sampler: 128,
  scratch: 1 << 20,
};

export function bookBytes(kind: BookKind, levels: number) {
  const both = 2 * levels * assumed.level;
  return kind === "tree" ? Math.ceil(both / assumed.treeFill) : both;
}

export function budget(b: Budget) {
  const parts = {
    books: b.instruments * bookBytes(b.book, b.levels),
    features:
      b.instruments *
      (b.features * assumed.featureState +
        b.parameters * assumed.parameterState +
        assumed.sampler),
    windows: b.instruments * b.window * assumed.windowValue,
    input: b.batch * assumed.inputRecord * b.outstanding * b.workers,
    output: b.batch * b.outputRow * b.workers,
    scratch: assumed.scratch * b.workers,
  };
  const total = Object.values(parts).reduce((sum, n) => sum + n, 0);
  return { parts, total };
}
