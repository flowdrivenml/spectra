"use client";
import { useState } from "react";
import {
  LINE,
  RECORDS,
  record,
  scan,
  scanLayouts,
  spans,
  type ScanLayout,
} from "@/lib/performance-data";

const shown = 3;

export function CacheLines() {
  const [layout, setLayout] = useState<ScanLayout>("aos");
  const [read, setRead] = useState<string[]>(["price", "quantity"]);
  const wanted = new Set(read);
  const result = scan(layout, wanted);
  const all = spans(layout, wanted);
  // Lines from the first one that holds a field being read.
  const first = Math.floor((all.find((s) => s.read)?.start ?? 0) / LINE);
  const lines = Array.from({ length: shown }, (_, i) => first + i);
  return (
    <figure className="demo not-prose" aria-label="Cache line utilization">
      <figcaption>
        <strong>Which bytes a scan loads</strong>
        <span className="illustrative">
          Computed from assumed widths, not measured
        </span>
      </figcaption>
      <div className="body">
        <div className="controls">
          <label>
            Layout
            <select
              value={layout}
              onChange={(e) => setLayout(e.target.value as ScanLayout)}
            >
              {Object.entries(scanLayouts).map(([key, text]) => (
                <option key={key} value={key}>
                  {text}
                </option>
              ))}
            </select>
          </label>
          {record.map((f) => (
            <label className="inline" key={f.name}>
              <input
                type="checkbox"
                checked={wanted.has(f.name)}
                onChange={(e) =>
                  setRead(
                    e.target.checked
                      ? [...read, f.name]
                      : read.filter((n) => n !== f.name),
                  )
                }
              />
              Read {f.name}
            </label>
          ))}
        </div>
        {lines.map((line) => (
          <div
            key={line}
            className="canon-bytes"
            style={{ flexWrap: "nowrap", marginBottom: "0.3rem" }}
            role="img"
            aria-label={`Cache line ${line}`}
          >
            {all
              .filter((s) => Math.floor(s.start / LINE) === line)
              .map((s) => (
                <span
                  key={s.start}
                  data-field={s.read ? s.name : "padding"}
                  style={{ flex: `${s.bytes} 1 0` }}
                  title={`${s.name}, ${s.bytes} B${s.read ? ", read" : ""}`}
                >
                  {s.read ? s.name : ""}
                </span>
              ))}
          </div>
        ))}
        <dl className="stats" aria-live="polite">
          <div>
            <dt>Lines loaded</dt>
            <dd data-testid="lines">{result.lines}</dd>
          </div>
          <div>
            <dt>Bytes loaded</dt>
            <dd>{(result.loaded / 1024).toFixed(1)} KiB</dd>
          </div>
          <div>
            <dt>Useful share</dt>
            <dd data-testid="utilization">
              {(100 * result.utilization).toFixed(0)}%
            </dd>
          </div>
        </dl>
        <p className="takeaway">
          A sequential scan over {RECORDS} records with 64-byte lines. Each row
          is one line; hatched cells are loaded or skipped but not used. Real
          cost also depends on prefetching, on which cache level holds the data
          and on the arithmetic done per value.
        </p>
      </div>
    </figure>
  );
}
