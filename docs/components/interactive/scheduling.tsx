"use client";
import { useState } from "react";
import { simulate, type Strategy } from "@/lib/schedule";

const tasks = [
  { name: "Trade imbalance", cost: 1 },
  { name: "Footprints", cost: 2 },
  { name: "OFI", cost: 4 },
  { name: "Liquidity withdrawal", cost: 7 },
  { name: "Trade entropy", cost: 2 },
];
const colors = ["cyan", "gold", "lavender", "coral", "mint"];
const strategies: [Strategy, string][] = [
  ["sequential", "Sequential"],
  ["static", "Static assignment"],
  ["dynamic", "Dynamic ready queue"],
];
const W = 900,
  row = 30,
  left = 76;

export function SchedulingDemo() {
  const [strategy, setStrategy] = useState<Strategy>("static");
  const [workers, setWorkers] = useState(3);
  const [buffer, setBuffer] = useState(4);
  const batches = 12;
  const results = strategies.map(([key]) =>
    simulate(tasks, batches, workers, buffer, key),
  );
  const result = results[strategies.findIndex(([key]) => key === strategy)];
  const longest = results[0].makespan;
  const scale = (W - left - 4) / longest;
  return (
    <figure className="demo not-prose" aria-label="Scheduling comparison">
      <figcaption>
        <strong>Heterogeneous feature workloads on a shared input</strong>
        <span className="illustrative">Simulated time units</span>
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
          <label>
            Workers: {workers}
            <input
              type="range"
              aria-label="Workers"
              min={1}
              max={5}
              value={workers}
              onChange={(e) => setWorkers(Number(e.target.value))}
            />
          </label>
          <label>
            Retained batch limit: {buffer}
            <input
              type="range"
              aria-label="Retained batch limit"
              min={1}
              max={batches}
              value={buffer}
              onChange={(e) => setBuffer(Number(e.target.value))}
            />
          </label>
        </div>
        <div className="scroll">
          <svg
            viewBox={`0 0 ${W} ${result.workers * row + 22}`}
            role="img"
            aria-label={`Timeline finishing after ${result.makespan} simulated units`}
          >
            {Array.from({ length: result.workers }, (_, w) => (
              <text key={w} x={0} y={w * row + 19}>
                worker {w + 1}
              </text>
            ))}
            {result.spans.map((s) => (
              <rect
                key={s.task + "-" + s.batch}
                x={left + s.start * scale}
                y={s.worker * row + 4}
                width={Math.max(1, (s.end - s.start) * scale - 1)}
                height={row - 8}
                rx={2}
                fill={`var(--${colors[s.task]})`}
              >
                <title>{`${tasks[s.task].name}, batch ${s.batch + 1}`}</title>
              </rect>
            ))}
            <text x={left} y={result.workers * row + 16}>
              0
            </text>
            <text x={W - 4} y={result.workers * row + 16} textAnchor="end">
              {longest} units (sequential)
            </text>
          </svg>
        </div>
        <dl className="stats">
          {tasks.map((task, i) => (
            <div key={task.name}>
              <dt style={{ borderBottom: `3px solid var(--${colors[i]})` }}>
                {task.name}
              </dt>
              <dd>{task.cost} / batch</dd>
            </div>
          ))}
        </dl>
        <div className="scroll">
          <table>
            <thead>
              <tr>
                <th>Strategy</th>
                <th>Makespan</th>
                <th>Workers busy</th>
                <th>Peak retained batches</th>
              </tr>
            </thead>
            <tbody>
              {strategies.map(([key, label], i) => (
                <tr key={key} data-current={key === strategy}>
                  <td>{label}</td>
                  <td data-testid={"makespan-" + key}>{results[i].makespan}</td>
                  <td>{Math.round(results[i].utilization * 100)}%</td>
                  <td>{results[i].peak}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="takeaway">
          A toy model with invented costs. It ignores decoding, cache effects,
          task overhead and memory bandwidth, so it cannot rank real schedulers.
        </p>
      </div>
    </figure>
  );
}
