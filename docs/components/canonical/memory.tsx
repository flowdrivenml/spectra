"use client";
import { useState } from "react";
import {
  estimate,
  layouts,
  metadata,
  numbers,
  type LayoutKind,
  type MetadataKind,
  type NumberKind,
  type RecordShape,
} from "@/lib/canonical";

const counts = [1_000, 16_384, 1_000_000, 100_000_000];
const size = (bytes: number) =>
  bytes < 1024
    ? `${bytes} B`
    : bytes < 1 << 20
      ? `${(bytes / 1024).toFixed(1)} KiB`
      : bytes < 1 << 30
        ? `${(bytes / (1 << 20)).toFixed(1)} MiB`
        : `${(bytes / (1 << 30)).toFixed(2)} GiB`;

export function MemoryLayout() {
  const [shape, setShape] = useState<RecordShape>({
    price: "i64",
    quantity: "i64",
    time: "i64",
    metadata: "sequence",
  });
  const [layout, setLayout] = useState<LayoutKind>("aos");
  const [count, setCount] = useState(counts[2]);
  const result = estimate(shape, layout, count);
  const names = [...new Set(result.segments.map((s) => s.name))];
  const pick = <T extends string>(
    label: string,
    value: T,
    options: [T, string][],
    set: (v: T) => void,
  ) => (
    <label>
      {label}
      <select value={value} onChange={(e) => set(e.target.value as T)}>
        {options.map(([key, text]) => (
          <option key={key} value={key}>
            {text}
          </option>
        ))}
      </select>
    </label>
  );
  const numberOptions = Object.entries(numbers).map(
    ([k, v]) => [k as NumberKind, v.label] as [NumberKind, string],
  );
  return (
    <figure className="demo not-prose" aria-label="Memory layout visualizer">
      <figcaption>
        <strong>The same trades, arranged differently</strong>
        <span className="illustrative">
          Illustrative estimate, not measured
        </span>
      </figcaption>
      <div className="body">
        <div className="controls">
          {pick(
            "Layout",
            layout,
            Object.entries(layouts) as [LayoutKind, string][],
            setLayout,
          )}
          {pick("Price type", shape.price, numberOptions, (price) =>
            setShape({ ...shape, price }),
          )}
          {pick("Quantity type", shape.quantity, numberOptions, (quantity) =>
            setShape({ ...shape, quantity }),
          )}
          {pick(
            "Timestamp",
            shape.time,
            [
              ["i64", "i64 nanoseconds"],
              ["i128", "i128 nanoseconds"],
            ],
            (time) => setShape({ ...shape, time }),
          )}
          {pick(
            "Metadata",
            shape.metadata,
            Object.entries(metadata).map(
              ([k, v]) =>
                [k as MetadataKind, v.label] as [MetadataKind, string],
            ),
            (m) => setShape({ ...shape, metadata: m }),
          )}
          {pick(
            "Records",
            String(count),
            counts.map((n) => [String(n), n.toLocaleString("en-US")]),
            (n) => setCount(Number(n)),
          )}
        </div>
        <div
          className="canon-bytes"
          role="img"
          aria-label={`Byte arrangement: ${layouts[layout]}. Fields: ${names.join(", ")}.`}
        >
          {result.segments.map((segment, i) => (
            <span
              key={i}
              data-field={segment.name}
              style={{ flexGrow: segment.bytes, flexBasis: segment.bytes * 5 }}
              title={`${segment.name}: ${segment.bytes} B`}
            >
              {segment.name === "padding" ? "pad" : segment.name}
            </span>
          ))}
        </div>
        <dl className="stats" aria-live="polite">
          <div>
            <dt>Field bytes per record</dt>
            <dd>{result.logical} B</dd>
          </div>
          <div>
            <dt>Occupied per record</dt>
            <dd data-testid="per-record">{+result.perRecord.toFixed(2)} B</dd>
          </div>
          <div>
            <dt>Padding, total</dt>
            <dd>{size(result.overhead)}</dd>
          </div>
          <div>
            <dt>Metadata, total</dt>
            <dd>{size(result.metadata)}</dd>
          </div>
          <div>
            <dt>Memory, total</dt>
            <dd data-testid="total">{size(result.total)}</dd>
          </div>
        </dl>
        <p className="takeaway">
          Computed from assumed widths and alignments for a 64-bit target. The
          Rust compiler chooses the order of a plain struct itself, so real
          sizes come from size_of and allocator measurements, not from this
          figure. The strip shows only the first few records or one block.
        </p>
      </div>
    </figure>
  );
}
