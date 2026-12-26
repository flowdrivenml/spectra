"use client";
import { useState } from "react";
import {
  END,
  customHistory,
  histories,
  history,
  type Change,
} from "@/lib/features/lab";
import { Slider, format } from "./shared";

function Path({ name, points }: { name: string; points: [number, number][] }) {
  const max = Math.max(30, ...points.map((p) => p[1]));
  const x = (t: number) => 4 + (t / END) * 312;
  const y = (v: number) => 66 - (v / max) * 52;
  const path = points
    .map(([t, v], i) => (i ? `H${x(t)}V${y(v)}` : `M${x(t)} ${y(v)}`))
    .join("");
  return (
    <section>
      <h4>{name}</h4>
      <svg
        viewBox="0 0 320 72"
        role="img"
        aria-label={`${name}: displayed size over time, ${points.map(([t, v]) => `${v} at ${t} ms`).join(", ")}`}
      >
        <path className="statistic" d={path} />
        <text x={4} y={11}>
          max {max}
        </text>
      </svg>
    </section>
  );
}

export default function HistoryLab() {
  const [interval, setEvery] = useState(1);
  const [own, setOwn] = useState("10, 25, 0, 5, 40");
  const sizes = own
    .split(/[\s,;]+/)
    .filter(Boolean)
    .map(Number)
    .filter((v) => Number.isFinite(v) && v >= 0);
  const rows: [string, Change[]][] = [
    ...Object.values(histories).map(
      (h) => [h.name, h.changes] as [string, Change[]],
    ),
    ["D: yours", customHistory(sizes)],
  ];
  const results = rows.map(
    ([name, changes]) => [name, history(changes, interval)] as const,
  );
  return (
    <figure className="lab feat flab not-prose" aria-label="History lab">
      <figcaption>
        <strong>One final book, several histories</strong>
        <span className="illustrative">Illustrative data</span>
      </figcaption>
      <div className="lab-controls">
        <Slider
          label="Feed publication interval (ms)"
          value={interval}
          min={1}
          max={END}
          onChange={setEvery}
        />
        <label>
          History D: sizes every 20 ms (up to 9, then 10)
          <input
            className="feat-sequence"
            value={own}
            onChange={(e) => setOwn(e.target.value)}
          />
        </label>
      </div>
      <div className="lab-panels">
        {results.map(([name, r]) => (
          <Path key={name} name={name} points={r.published} />
        ))}
      </div>
      <div className="table-scroll" tabIndex={0}>
        <table>
          <thead>
            <tr>
              <th>History</th>
              <th>Final size</th>
              <th>Additions ≥</th>
              <th>Reductions ≥</th>
              <th>Executed</th>
              <th>Occupancy episodes</th>
              <th>Share of time occupied</th>
              <th>Time-weighted size</th>
            </tr>
          </thead>
          <tbody>
            {results.map(([name, r]) => (
              <tr key={name}>
                <td>{name}</td>
                <td>{r.final}</td>
                <td>{r.additions}</td>
                <td>{r.reductions}</td>
                <td>{r.executed}</td>
                <td>{r.episodes}</td>
                <td>{format(r.occupied)}</td>
                <td>{format(r.meanSize)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </figure>
  );
}
