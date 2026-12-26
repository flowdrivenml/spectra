"use client";
import { useState } from "react";
import {
  assumed,
  bookKinds,
  budget,
  type BookKind,
  type Budget,
} from "@/lib/performance-data";

const size = (bytes: number) =>
  bytes < 1 << 20
    ? `${(bytes / 1024).toFixed(1)} KiB`
    : bytes < 1 << 30
      ? `${(bytes / (1 << 20)).toFixed(1)} MiB`
      : `${(bytes / (1 << 30)).toFixed(2)} GiB`;

const choices: [keyof Budget, string, number[]][] = [
  ["instruments", "Instruments", [1, 10, 100, 1000]],
  ["levels", "Levels, slots or depth per side", [10, 100, 1000, 100_000]],
  ["features", "Feature states per instrument", [10, 100, 1000]],
  ["parameters", "Parameter variations", [0, 1000, 100_000, 1_000_000]],
  ["window", "Rolling window values", [0, 1000, 100_000]],
  ["workers", "Workers", [1, 4, 16, 64]],
  ["batch", "Batch records", [1, 1024, 65_536]],
  ["outstanding", "Input batches per worker", [1, 2, 4]],
  ["outputRow", "Output row bytes", [64, 512, 4096]],
];

const names = {
  books: "Order books",
  features: "Feature and sampling state",
  windows: "Rolling windows",
  input: "Input batches",
  output: "Output batches",
  scratch: "Scratch",
};

const budgets = [256, 1024, 8192, 65_536].map((mib) => mib * (1 << 20));

export function MemoryBudget() {
  const [input, setInput] = useState<Budget>({
    instruments: 10,
    book: "tree",
    levels: 1000,
    features: 100,
    parameters: 1000,
    window: 1000,
    workers: 4,
    batch: 65_536,
    outstanding: 2,
    outputRow: 512,
  });
  const [limit, setLimit] = useState(budgets[1]);
  const { parts, total } = budget(input);
  return (
    <figure className="demo not-prose" aria-label="Memory budget estimate">
      <figcaption>
        <strong>Estimate memory before processing</strong>
        <span className="illustrative">
          Illustrative estimate, not measured
        </span>
      </figcaption>
      <div className="body">
        <div className="controls">
          <label>
            Order book
            <select
              value={input.book}
              onChange={(e) =>
                setInput({ ...input, book: e.target.value as BookKind })
              }
            >
              {Object.entries(bookKinds).map(([key, text]) => (
                <option key={key} value={key}>
                  {text}
                </option>
              ))}
            </select>
          </label>
          {choices.map(([key, label, values]) => (
            <label key={key}>
              {label}
              <select
                value={input[key]}
                onChange={(e) =>
                  setInput({ ...input, [key]: Number(e.target.value) })
                }
              >
                {values.map((v) => (
                  <option key={v} value={v}>
                    {v.toLocaleString("en-US")}
                  </option>
                ))}
              </select>
            </label>
          ))}
          <label>
            Memory budget
            <select
              value={limit}
              onChange={(e) => setLimit(Number(e.target.value))}
            >
              {budgets.map((b) => (
                <option key={b} value={b}>
                  {size(b)}
                </option>
              ))}
            </select>
          </label>
        </div>
        <dl className="stats">
          {Object.entries(parts).map(([key, bytes]) => (
            <div key={key}>
              <dt>{names[key as keyof typeof names]}</dt>
              <dd>{size(bytes)}</dd>
            </div>
          ))}
          <div>
            <dt>Total</dt>
            <dd data-testid="budget-total">{size(total)}</dd>
          </div>
        </dl>
        <p role="status">
          {total <= limit
            ? "Within budget. A plan would still reserve headroom."
            : "Over budget. A plan would be changed or refused before processing."}
        </p>
        <p className="takeaway">
          Assumes {assumed.level} bytes per level, tree nodes{" "}
          {100 * assumed.treeFill}% full, {assumed.featureState} bytes per
          feature state, {assumed.parameterState} per parameter state (applied
          per instrument), {assumed.windowValue} per window value,{" "}
          {assumed.inputRecord} per input record and {size(assumed.scratch)} of
          scratch per worker. Code, allocator overhead and mapped pages are not
          counted.
        </p>
      </div>
    </figure>
  );
}
