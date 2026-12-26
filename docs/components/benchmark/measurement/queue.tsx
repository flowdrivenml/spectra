"use client";
import { useState } from "react";
import { mm1Sojourn } from "@/lib/benchmark/stats";

const W = 640;
const H = 220;

export function QueueChart() {
  const [percent, setPercent] = useState(80);
  const rho = percent / 100;
  const time = mm1Sojourn(rho);
  const x = (v: number) => 40 + v * (W - 60);
  const y = (v: number) => 190 - (Math.min(v, 20) / 20) * 170;
  return (
    <figure
      className="demo not-prose"
      aria-label="Waiting time and utilization"
    >
      <figcaption>
        <strong>Waiting grows with utilization</strong>
        <span className="illustrative">M/M/1 model, not a measurement</span>
      </figcaption>
      <div className="body">
        <div className="controls">
          <label>
            Utilization ρ: {percent}%
            <input
              type="range"
              min={5}
              max={95}
              value={percent}
              onChange={(e) => setPercent(Number(e.target.value))}
            />
          </label>
        </div>
        <dl className="stats" aria-live="polite">
          <div>
            <dt>Service time</dt>
            <dd>1.00 S</dd>
          </div>
          <div>
            <dt>Mean waiting time</dt>
            <dd>{(time - 1).toFixed(2)} S</dd>
          </div>
          <div>
            <dt>Mean time in stage</dt>
            <dd data-testid="queue-time">{time.toFixed(2)} S</dd>
          </div>
          <div>
            <dt>Mean events in stage</dt>
            <dd>{(rho * time).toFixed(2)}</dd>
          </div>
        </dl>
        <div className="scroll" tabIndex={0}>
          <svg
            viewBox={`0 0 ${W} ${H}`}
            role="img"
            aria-label={`Time in stage against utilization. At ${percent} percent it is ${time.toFixed(2)} service times.`}
          >
            <line x1={40} y1={190} x2={W - 20} y2={190} stroke="var(--line)" />
            <line x1={40} y1={20} x2={40} y2={190} stroke="var(--line)" />
            {[0, 0.25, 0.5, 0.75, 1].map((v) => (
              <text key={v} x={x(v)} y={205} textAnchor="middle">
                {v * 100}%
              </text>
            ))}
            {[1, 10, 20].map((v) => (
              <text key={v} x={34} y={y(v) + 4} textAnchor="end">
                {v} S
              </text>
            ))}
            <polyline
              fill="none"
              stroke="var(--gold)"
              strokeWidth={2.5}
              points={Array.from({ length: 96 }, (_, i) => i / 100)
                .map((v) => `${x(v)},${y(mm1Sojourn(v))}`)
                .join(" ")}
            />
            <line
              x1={40}
              x2={W - 20}
              y1={y(1)}
              y2={y(1)}
              stroke="var(--mint)"
              strokeDasharray="6 4"
            />
            <circle cx={x(rho)} cy={y(time)} r={5} fill="var(--cyan)" />
          </svg>
        </div>
      </div>
    </figure>
  );
}
