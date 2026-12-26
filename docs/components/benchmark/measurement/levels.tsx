"use client";
import { useState } from "react";
import { nested } from "@/lib/benchmark/stats";

const levels = [
  {
    name: "Microbenchmark",
    measures: "One operation, such as a price-level update or an EWMA step.",
    sees: "Instruction cost of the operation on warm, small data.",
    misses: "Cache pressure from other work, allocation, I/O, scheduling.",
  },
  {
    name: "Component",
    measures:
      "One complete component on a recorded stream, such as a bar builder.",
    sees: "State size, branch behavior and allocation under real event mixes.",
    misses: "Hand-over costs to neighbors and contention for cores and memory.",
  },
  {
    name: "Pipeline",
    measures: "Connected components, such as decode, normalize and merge.",
    sees: "Queues, batch conversion, backpressure and the slowest stage.",
    misses: "Startup, finalization and the cost of publishing outputs.",
  },
  {
    name: "End to end",
    measures:
      "A whole representative job from input files to finished outputs.",
    sees: "The time and resources a user actually pays.",
    misses: "Behavior at sizes and rates the workload does not contain.",
  },
  {
    name: "Scaling and stress",
    measures: "The same job while instruments, depth, rate or workers change.",
    sees: "Where saturation, memory limits and tail latency begin.",
    misses: "Nothing new by itself; it repeats the levels below under load.",
  },
];

const shareLabels = [
  "Share of the component spent in the operation",
  "Share of the pipeline spent in the component",
  "Share of the full run spent in the pipeline",
];

export function BenchmarkLevels() {
  const [selected, setSelected] = useState(0);
  const [factor, setFactor] = useState(3);
  const [shares, setShares] = useState([60, 40, 70]);
  const gains = nested(
    factor,
    shares.map((s) => s / 100),
  );
  const level = levels[selected];
  return (
    <figure className="demo not-prose bm-levels" aria-label="Benchmark levels">
      <figcaption>
        <strong>Five levels, and how far a gain travels</strong>
        <span className="illustrative">Illustrative shares</span>
      </figcaption>
      <div className="body">
        <ol className="bm-stack">
          {levels.map((l, i) => (
            <li key={l.name}>
              <button
                type="button"
                aria-pressed={i === selected}
                onClick={() => setSelected(i)}
              >
                <span>
                  {i + 1}. {l.name}
                </span>
                {i < gains.length && (
                  <span className="bm-gain">
                    <span
                      className="bm-bar"
                      style={{ width: `${((gains[i] - 1) / 9) * 100}%` }}
                    />
                    <b data-testid={"level-gain-" + i}>
                      {gains[i].toFixed(2)}×
                    </b>
                  </span>
                )}
              </button>
            </li>
          ))}
        </ol>
        <dl className="bm-detail" aria-live="polite">
          <dt>Measures</dt>
          <dd>{level.measures}</dd>
          <dt>Reveals</dt>
          <dd>{level.sees}</dd>
          <dt>Does not reveal</dt>
          <dd>{level.misses}</dd>
        </dl>
        <div className="controls">
          <label>
            Operation speedup: {factor}×
            <input
              type="range"
              min={1}
              max={10}
              value={factor}
              onChange={(e) => setFactor(Number(e.target.value))}
            />
          </label>
          {shareLabels.map((label, i) => (
            <label key={label}>
              {label}: {shares[i]}%
              <input
                type="range"
                min={0}
                max={100}
                step={5}
                value={shares[i]}
                aria-label={label}
                onChange={(e) =>
                  setShares(
                    shares.map((s, j) =>
                      j === i ? Number(e.target.value) : s,
                    ),
                  )
                }
              />
            </label>
          ))}
        </div>
        <p className="takeaway">
          Each level applies Amdahl&apos;s law to the gain of the level below.
          This assumes time adds up serially. With overlapping stages or a
          bottleneck elsewhere, the end-to-end gain can be smaller still, so it
          has to be measured.
        </p>
      </div>
    </figure>
  );
}
