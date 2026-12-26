"use client";
import { useState } from "react";
import { operators, schedule, type Assignment } from "@/lib/benchmark/systems";
import { Slider } from "./controls";

const strategies: [Assignment, string][] = [
  ["naive", "Naive (equal counts)"],
  ["greedy", "Greedy, given order"],
  ["lpt", "Longest first"],
];
const colors = [
  "cyan",
  "blue",
  "coral",
  "gold",
  "orange",
  "lavender",
  "coral",
  "mint",
  "cyan",
];
const color = (op: number) => (op < 0 ? "quiet" : colors[op]);
const W = 900,
  row = 30,
  left = 76;

export function CostScheduling() {
  const [strategy, setStrategy] = useState<Assignment>("naive");
  const [workers, setWorkers] = useState(3);
  const [together, setTogether] = useState(true);
  const [error, setError] = useState(0);
  const [contention, setContention] = useState(0);
  const results = strategies.map(([key]) =>
    schedule({
      workers,
      strategy: key,
      together,
      error: error / 100,
      contention: contention / 100,
    }),
  );
  const result = results[strategies.findIndex(([key]) => key === strategy)];
  const longest = Math.max(...results.map((r) => r.makespan));
  const scale = (W - left - 4) / longest;
  const ms = (x: number) => Math.round(x) + " ms";
  return (
    <figure className="demo not-prose sys" aria-label="Cost-aware assignment">
      <figcaption>
        <strong>Assigning work groups to workers</strong>
        <span className="illustrative">Simulation · invented costs</span>
      </figcaption>
      <div className="body">
        <div className="controls">
          {strategies.map(([key, label]) => (
            <button
              type="button"
              key={key}
              aria-pressed={strategy === key}
              onClick={() => setStrategy(key)}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="controls">
          <Slider
            label="Workers"
            value={workers}
            show={String(workers)}
            min={1}
            max={8}
            onChange={setWorkers}
          />
          <Slider
            label="Estimate error"
            value={error}
            show={`±${error}%`}
            min={0}
            max={60}
            step={10}
            onChange={setError}
          />
          <Slider
            label="Contention per extra worker"
            value={contention}
            show={`${contention}%`}
            min={0}
            max={20}
            onChange={setContention}
          />
          <label className="inline">
            <input
              type="checkbox"
              checked={together}
              onChange={(e) => setTogether(e.target.checked)}
            />
            Keep the shared dependency in one group
          </label>
        </div>
        <div className="scroll" tabIndex={0}>
          <svg
            viewBox={`0 0 ${W} ${workers * row + 22}`}
            role="img"
            aria-label={`Worker timeline finishing after ${ms(result.makespan)} simulated`}
          >
            {result.lanes.map((lane, w) => (
              <g key={w}>
                <text x={0} y={w * row + 19}>
                  worker {w + 1}
                </text>
                <rect
                  x={left}
                  y={w * row + 4}
                  width={result.makespan * scale}
                  height={row - 8}
                  fill="none"
                  stroke="var(--line)"
                  strokeDasharray="3 3"
                />
                {lane.segments.map((s) => (
                  <rect
                    key={s.name}
                    x={left + s.start * scale}
                    y={w * row + 4}
                    width={Math.max(1, (s.end - s.start) * scale - 1)}
                    height={row - 8}
                    rx={2}
                    fill={`var(--${color(s.op)})`}
                    opacity={s.op === 6 || s.op === 8 ? 0.6 : 1}
                  >
                    <title>{`${s.name}: ${ms(s.end - s.start)}`}</title>
                  </rect>
                ))}
              </g>
            ))}
            <text x={left} y={workers * row + 16}>
              0
            </text>
            <text x={W - 4} y={workers * row + 16} textAnchor="end">
              {ms(longest)}
            </text>
          </svg>
        </div>
        <ul className="sys-lanes">
          {result.lanes.map((lane, w) => (
            <li key={w}>
              <b>
                Worker {w + 1}: {ms(lane.load)}
              </b>{" "}
              (idle {ms(result.makespan - lane.load)}):{" "}
              {lane.segments.map((s) => s.name).join(", ") || "nothing"}
            </li>
          ))}
        </ul>
        <div className="scroll" tabIndex={0}>
          <table>
            <thead>
              <tr>
                <th>Assignment</th>
                <th>Completion</th>
                <th>Predicted</th>
                <th>Total idle</th>
                <th>Busy</th>
                <th>Memory</th>
              </tr>
            </thead>
            <tbody>
              {strategies.map(([key, label], i) => (
                <tr key={key} data-current={key === strategy}>
                  <td>{label}</td>
                  <td data-testid={"completion-" + key}>
                    {ms(results[i].makespan)}
                  </td>
                  <td>{ms(results[i].predictedMakespan)}</td>
                  <td>{ms(results[i].idle)}</td>
                  <td>{Math.round(results[i].utilization * 100)}%</td>
                  <td>{Math.round(results[i].memoryMb)} MB</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="takeaway">
          {operators.length} operators over 1M trades, 10M depth updates and
          2,000 bars. Grey segments recompute the shared withdrawal stream.
          Memory is persistent state, 64 MB of shared input batches and 8 MB of
          output buffer per busy worker. No cache, synchronization or queueing
          effect is modelled beyond the contention factor.
        </p>
      </div>
    </figure>
  );
}
