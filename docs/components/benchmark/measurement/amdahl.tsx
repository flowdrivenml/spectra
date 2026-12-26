"use client";
import { useState } from "react";
import { amdahl, efficiency } from "@/lib/benchmark/stats";

const W = 640;
const H = 250;
const max = 64;

export function AmdahlChart() {
  const [percent, setPercent] = useState(70);
  const [s, setS] = useState(8);
  const [parallel, setParallel] = useState(false);
  const f = percent / 100;
  const total = amdahl(f, s);
  const limit = f < 1 ? 1 / (1 - f) : Infinity;
  const top = Math.min(64, Math.max(2, Math.ceil(Math.min(limit, 64) * 1.1)));
  const x = (v: number) => 40 + (Math.log2(v) / Math.log2(max)) * (W - 60);
  const y = (v: number) => 215 - ((Math.min(v, top) - 1) / (top - 1)) * 195;
  const points = Array.from({ length: 121 }, (_, i) => 2 ** (i / 20));
  const xName = parallel ? "workers p" : "stage speedup s";
  return (
    <figure className="demo not-prose" aria-label="Amdahl's law">
      <figcaption>
        <strong>Amdahl&apos;s law</strong>
        <span className="illustrative">Analytical model</span>
      </figcaption>
      <div className="body">
        <div className="controls">
          <label>
            {parallel ? "Parallelizable fraction" : "Stage fraction"} f:{" "}
            {percent}%
            <input
              type="range"
              min={0}
              max={100}
              value={percent}
              onChange={(e) => setPercent(Number(e.target.value))}
            />
          </label>
          <label>
            {parallel ? "Workers p" : "Stage speedup s"}: {s}
            <input
              type="range"
              min={1}
              max={max}
              value={s}
              onChange={(e) => setS(Number(e.target.value))}
            />
          </label>
          <label className="inline">
            <input
              type="checkbox"
              checked={parallel}
              onChange={(e) => setParallel(e.target.checked)}
            />
            Read as parallel workers
          </label>
        </div>
        <dl className="stats" aria-live="polite">
          <div>
            <dt>Overall speedup</dt>
            <dd data-testid="amdahl-speedup">{total.toFixed(2)}×</dd>
          </div>
          <div>
            <dt>Upper bound 1 / (1 − f)</dt>
            <dd>{f < 1 ? limit.toFixed(2) + "×" : "none"}</dd>
          </div>
          {parallel ? (
            <div>
              <dt>Parallel efficiency</dt>
              <dd data-testid="amdahl-efficiency">
                {(efficiency(total, s) * 100).toFixed(1)}%
              </dd>
            </div>
          ) : (
            <div>
              <dt>Run time saved</dt>
              <dd>{((1 - 1 / total) * 100).toFixed(1)}%</dd>
            </div>
          )}
        </dl>
        <div className="scroll" tabIndex={0}>
          <svg
            viewBox={`0 0 ${W} ${H}`}
            role="img"
            aria-label={`Overall speedup against ${xName}. At ${s} it is ${total.toFixed(2)}.`}
          >
            <line x1={40} y1={215} x2={W - 20} y2={215} stroke="var(--line)" />
            <line x1={40} y1={20} x2={40} y2={215} stroke="var(--line)" />
            {[1, 2, 4, 8, 16, 32, 64].map((v) => (
              <text key={v} x={x(v)} y={230} textAnchor="middle">
                {v}
              </text>
            ))}
            <text x={W / 2} y={246} textAnchor="middle">
              {xName} (log scale)
            </text>
            {[1, (1 + top) / 2, top].map((v) => (
              <text key={v} x={34} y={y(v) + 4} textAnchor="end">
                {Number(v.toFixed(1))}
              </text>
            ))}
            {limit <= top && (
              <>
                <line
                  x1={40}
                  x2={W - 20}
                  y1={y(limit)}
                  y2={y(limit)}
                  stroke="var(--coral)"
                  strokeDasharray="6 4"
                />
                <text x={W - 20} y={y(limit) - 5} textAnchor="end">
                  bound
                </text>
              </>
            )}
            <polyline
              fill="none"
              stroke="var(--gold)"
              strokeWidth={2.5}
              points={points.map((v) => `${x(v)},${y(amdahl(f, v))}`).join(" ")}
            />
            <circle cx={x(s)} cy={y(total)} r={5} fill="var(--cyan)" />
          </svg>
        </div>
        <p className="takeaway">
          The model assumes a fixed problem size, serial stages and no added
          overhead. Measured speedup also pays for synchronization, memory
          bandwidth and uneven task sizes.
        </p>
      </div>
    </figure>
  );
}
