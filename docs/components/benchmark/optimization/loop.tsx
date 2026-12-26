"use client";
import { useState, type KeyboardEvent } from "react";

type Lane = 0 | 1 | 2 | 3;
const lanes = ["Optimizer", "Orchestrator", "Rust process", "Storage"];

const steps: {
  lane: Lane;
  short: string;
  title: string;
  detail: string;
  failure: string;
}[] = [
  {
    lane: 1,
    short: "Discover",
    title: "Discover registered components",
    detail:
      "Ask a prebuilt runner to print its registry: implementations, parameter schemas, build identity.",
    failure:
      "A missing or unreadable build stops the study before any trial exists.",
  },
  {
    lane: 1,
    short: "Load workload",
    title: "Load a benchmark workload",
    detail:
      "Resolve the workload manifest and check input digests once per study.",
    failure: "A digest mismatch stops the study; inputs are part of identity.",
  },
  {
    lane: 1,
    short: "Build space",
    title: "Construct a valid parameter space",
    detail:
      "Combine declared schemas, hardware capabilities and constraints. Store the space digest with the study.",
    failure:
      "An empty space, or a changed one on resume, is refused rather than silently continued.",
  },
  {
    lane: 0,
    short: "Ask",
    title: "Ask the optimizer for a candidate",
    detail:
      "The sampler proposes parameter values from the trials it has seen.",
    failure: "Stop here when the trial or time budget is exhausted.",
  },
  {
    lane: 1,
    short: "Validate",
    title: "Validate compatibility",
    detail:
      "Check constraints, the memory estimate and whether this key was already evaluated.",
    failure:
      "Invalid: record the reason without launching. Duplicate: reuse or repeat deliberately, and say which.",
  },
  {
    lane: 2,
    short: "Run",
    title: "Launch an isolated benchmark process",
    detail:
      "One process per trial, exclusive measurement resources, time and memory limits, explicit seed.",
    failure:
      "Timeout, out of memory or crash: record status and reason; no metrics.",
  },
  {
    lane: 2,
    short: "Verify",
    title: "Verify correctness",
    detail:
      "Compare output with the reference under the declared equivalence policy.",
    failure: "Failed: kept with its reason, never ranked.",
  },
  {
    lane: 2,
    short: "Measure",
    title: "Collect measurements",
    detail:
      "Repetitions after warm-up; time, resources and counters go to a result document.",
    failure:
      "Excessive dispersion marks the trial for repetition, not for averaging away.",
  },
  {
    lane: 3,
    short: "Persist",
    title: "Persist the result",
    detail:
      "Write the record atomically before telling the optimizer, whatever the status.",
    failure:
      "If the write fails, stop: an unrecorded trial must not influence the search.",
  },
  {
    lane: 1,
    short: "Objectives",
    title: "Return objective values",
    detail:
      "Report objectives and constraint values for eligible trials; a failed or pruned state otherwise.",
    failure: "Never substitute zero or a large number for a missing value.",
  },
  {
    lane: 0,
    short: "Update",
    title: "Generate the next configuration",
    detail: "The sampler updates its model from the recorded history.",
    failure:
      "Trials left running by an interrupted study are reconciled before resuming.",
  },
  {
    lane: 1,
    short: "Stop?",
    title: "Continue until a stopping condition",
    detail:
      "Trial ceiling, time budget, or no improvement over a declared window.",
    failure: "Then re-run the finalists with more repetitions.",
  },
];

const scenarios: Record<string, { path: number[]; note: string }> = {
  "Successful trial": {
    path: [3, 4, 5, 6, 7, 8, 9, 10, 11],
    note: "Status ok with metrics.",
  },
  "Incompatible configuration": {
    path: [3, 4, 8, 9, 10, 11],
    note: "Status invalid; nothing is launched.",
  },
  "Timeout or crash": {
    path: [3, 4, 5, 8, 9, 10, 11],
    note: "Status timeout, oom or failed; no verification, no metrics.",
  },
  "Wrong output": {
    path: [3, 4, 5, 6, 8, 9, 10, 11],
    note: "Status failed; the timing is discarded from ranking.",
  },
  "First trial of a study": {
    path: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
    note: "Setup steps run once, then the loop begins at Ask.",
  },
};

const X = [85, 265, 445, 615];
const y = (i: number) => 52 + i * 46;

export function OptimizationLoop() {
  const [scenario, setScenario] = useState("First trial of a study");
  const [current, setCurrent] = useState(0);
  const { path, note } = scenarios[scenario];
  const at = path.indexOf(current);
  const step = steps[current];
  const go = (d: number) =>
    setCurrent(
      path[Math.max(0, Math.min(path.length - 1, Math.max(at, 0) + d))],
    );
  const key = (e: KeyboardEvent, i: number) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      setCurrent(i);
    }
  };
  return (
    <figure
      className="demo bench-opt not-prose"
      aria-label="Proposed optimization loop"
    >
      <figcaption>
        <strong>Proposed optimization loop</strong>
      </figcaption>
      <div className="body">
        <div className="controls">
          <label>
            Trace
            <select
              value={scenario}
              onChange={(e) => {
                setScenario(e.target.value);
                setCurrent(scenarios[e.target.value].path[0]);
              }}
            >
              {Object.keys(scenarios).map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          </label>
          <button type="button" onClick={() => go(-1)} disabled={at <= 0}>
            Previous step
          </button>
          <button
            type="button"
            onClick={() => go(1)}
            disabled={at === path.length - 1}
          >
            Next step
          </button>
        </div>
        <div className="scroll">
          <svg
            className="loop"
            viewBox="0 0 720 610"
            role="group"
            aria-label="Loop steps by process"
          >
            <defs>
              <marker
                id="bench-loop-arrow"
                viewBox="0 0 8 8"
                refX={7}
                refY={4}
                markerWidth={7}
                markerHeight={7}
                orient="auto-start-reverse"
              >
                <path className="arrow" d="M0 0L8 4L0 8Z" />
              </marker>
            </defs>
            {lanes.map((name, i) => (
              <g key={name}>
                <line
                  className="gridline"
                  x1={X[i]}
                  x2={X[i]}
                  y1={26}
                  y2={600}
                />
                <text className="lane" x={X[i]} y={16} textAnchor="middle">
                  {name}
                </text>
              </g>
            ))}
            {path.slice(1).map((to, i) => {
              const from = path[i];
              const a = steps[from].lane;
              const b = steps[to].lane;
              return (
                <path
                  key={from + "-" + to}
                  className="edge"
                  markerEnd="url(#bench-loop-arrow)"
                  d={
                    a === b
                      ? `M${X[a]} ${y(from) + 16}V${y(to) - 16}`
                      : `M${X[a] + (b > a ? 62 : -62)} ${y(from)}H${X[b]}V${y(to) - 16}`
                  }
                />
              );
            })}
            <path
              className="edge back"
              markerEnd="url(#bench-loop-arrow)"
              d={`M${X[1] - 62} ${y(11)}H12V${y(3)}H${X[0] - 62}`}
            />
            <text x={18} y={y(7)}>
              repeat
            </text>
            {steps.map((s, i) => (
              <g
                key={s.title}
                className={
                  "node" +
                  (i === current ? " current" : "") +
                  (path.includes(i) ? "" : " off")
                }
                role="button"
                tabIndex={0}
                aria-pressed={i === current}
                aria-label={i + 1 + ". " + s.title}
                onClick={() => setCurrent(i)}
                onKeyDown={(e) => key(e, i)}
              >
                <rect
                  x={X[s.lane] - 62}
                  y={y(i) - 16}
                  width={124}
                  height={32}
                  rx={4}
                />
                <text x={X[s.lane]} y={y(i) + 4} textAnchor="middle">
                  {i + 1}. {s.short}
                </text>
              </g>
            ))}
          </svg>
        </div>
        <div className="step-detail" aria-live="polite">
          <strong>
            {current + 1}. {step.title}
          </strong>
          <p>{step.detail}</p>
          <p>
            <em>On failure:</em> {step.failure}
          </p>
          <p>
            {scenario}: {note}
          </p>
        </div>
      </div>
    </figure>
  );
}
