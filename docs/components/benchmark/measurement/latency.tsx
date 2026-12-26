"use client";
import { useMemo, useState } from "react";
import { latencySample } from "@/data/benchmark/latency";
import { mean, percentile } from "@/lib/benchmark/stats";

const marks = [
  ["p50", 0.5, "var(--mint)"],
  ["p90", 0.9, "var(--cyan)"],
  ["p95", 0.95, "var(--blue)"],
  ["p99", 0.99, "var(--gold)"],
  ["p99.9", 0.999, "var(--orange)"],
  ["max", 1, "var(--coral)"],
] as const;
const W = 640;
const H = 230;
const bins = 60;

export function LatencyChart() {
  const [n, setN] = useState(5000);
  const [stall, setStall] = useState(0.5);
  const [size, setSize] = useState(200);
  const sample = useMemo(
    () => latencySample(n, stall / 100, size),
    [n, stall, size],
  );
  const rows = marks.map(([name, q, color]) => {
    const value = percentile(sample, q);
    return {
      name,
      color,
      value,
      above: sample.filter((x) => x > value).length,
    };
  });
  // Logarithmic latency axis from 1 microsecond to 1 millisecond.
  const x = (v: number) =>
    20 + (Math.min(3, Math.max(0, Math.log10(v))) / 3) * (W - 40);
  const counts = new Array<number>(bins).fill(0);
  for (const v of sample)
    counts[
      Math.min(bins - 1, Math.max(0, Math.floor((Math.log10(v) / 3) * bins)))
    ]++;
  // Bar height is also logarithmic, so that a handful of stalls stays visible.
  const top = Math.log10(1 + Math.max(...counts));
  return (
    <figure className="demo not-prose" aria-label="Latency percentiles">
      <figcaption>
        <strong>Percentiles of one latency sample</strong>
        <span className="illustrative">Illustrative simulated data</span>
      </figcaption>
      <div className="body">
        <div className="controls">
          <label>
            Events: {n.toLocaleString("en-US")}
            <input
              type="range"
              min={500}
              max={20000}
              step={500}
              value={n}
              onChange={(e) => setN(Number(e.target.value))}
            />
          </label>
          <label>
            Events that stall: {stall.toFixed(1)}%
            <input
              type="range"
              min={0}
              max={5}
              step={0.1}
              value={stall}
              onChange={(e) => setStall(Number(e.target.value))}
            />
          </label>
          <label>
            Typical stall: {size} µs
            <input
              type="range"
              min={20}
              max={600}
              step={20}
              value={size}
              onChange={(e) => setSize(Number(e.target.value))}
            />
          </label>
        </div>
        <div className="scroll" tabIndex={0}>
          <svg
            viewBox={`0 0 ${W} ${H}`}
            role="img"
            aria-label="Histogram of latency on a logarithmic axis with percentile markers. Values are listed in the table below."
          >
            {counts.map((c, i) => {
              const h = (Math.log10(1 + c) / top) * 150;
              return (
                <rect
                  key={i}
                  x={20 + (i * (W - 40)) / bins}
                  y={200 - h}
                  width={(W - 40) / bins - 1}
                  height={h}
                  fill="var(--lavender)"
                  opacity={0.55}
                >
                  <title>{`${c} events between ${Math.pow(10, (i / bins) * 3).toFixed(1)} and ${Math.pow(10, ((i + 1) / bins) * 3).toFixed(1)} µs`}</title>
                </rect>
              );
            })}
            {rows.map((r, i) => (
              <g key={r.name}>
                <line
                  x1={x(r.value)}
                  x2={x(r.value)}
                  y1={12 + i * 11}
                  y2={200}
                  stroke={r.color}
                  strokeWidth={1.5}
                />
                <text x={x(r.value) + 3} y={18 + i * 11}>
                  {r.name}
                </text>
              </g>
            ))}
            {[1, 10, 100, 1000].map((v) => (
              <text
                key={v}
                x={x(v)}
                y={218}
                textAnchor={v === 1000 ? "end" : "middle"}
              >
                {v} µs
              </text>
            ))}
          </svg>
        </div>
        <div className="scroll" tabIndex={0}>
          <table>
            <thead>
              <tr>
                <th>Statistic</th>
                <th>Latency (µs)</th>
                <th>Events above</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>mean</td>
                <td>{mean(sample).toFixed(1)}</td>
                <td />
              </tr>
              {rows.map((r) => (
                <tr key={r.name}>
                  <td>
                    <span
                      className="bm-key"
                      style={{ background: r.color }}
                      aria-hidden="true"
                    />
                    {r.name}
                  </td>
                  <td data-testid={"latency-" + r.name}>
                    {r.value.toFixed(1)}
                  </td>
                  <td>{r.above}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="takeaway">
          Raise the stall share past 1% and p99 jumps while p50 barely moves.
          Lower the event count and p99.9 rests on only a few observations.
        </p>
      </div>
    </figure>
  );
}
