"use client";
import { useMemo, useState } from "react";
import { study, workloads } from "@/data/benchmark/explorer";
import {
  eligible,
  feasible,
  objectiveKeys,
  objectives,
  paretoFront,
  preferred,
  type Objective,
  type Ranked,
  type Result,
  type Weights,
} from "@/lib/benchmark/optimize";
import { Badge, Scatter, describe, num, show } from "./charts";

export const profiles: Record<string, Weights> = {
  Balanced: { throughput: 1, p99_us: 1, memory_mib: 1, core_seconds: 1 },
  "Offline throughput": {
    throughput: 1,
    core_seconds: 0.2,
    memory_mib: 0.05,
  },
  "Incremental low latency": { p99_us: 1, memory_mib: 0.1, throughput: 0.1 },
  "Memory constrained": { memory_mib: 1, throughput: 0.15 },
};

export function ObjectiveSelect({
  label,
  value,
  onChange,
}: {
  label: string;
  value: Objective;
  onChange: (v: Objective) => void;
}) {
  return (
    <label>
      {label}
      <select
        value={value}
        onChange={(e) => onChange(e.target.value as Objective)}
      >
        {objectiveKeys.map((k) => (
          <option key={k} value={k}>
            {objectives[k].label}
          </option>
        ))}
      </select>
    </label>
  );
}

/** A slider over the values that actually occur, ending at "no limit". */
function Limit({
  label,
  unit,
  values,
  value,
  onChange,
}: {
  label: string;
  unit: string;
  values: number[];
  value?: number;
  onChange: (v?: number) => void;
}) {
  const sorted = [...values].sort((a, b) => a - b);
  const n = sorted.length;
  const index = value === undefined ? n : sorted.indexOf(value);
  const text = value === undefined ? "none" : num(value) + " " + unit;
  return (
    <label>
      {label}: {text}
      <input
        type="range"
        min={0}
        max={n}
        value={index < 0 ? n : index}
        aria-valuetext={text}
        onChange={(e) => onChange(sorted[Number(e.target.value)])}
      />
    </label>
  );
}

export function ParetoView({
  results,
  selected,
  onSelect,
  imported = false,
}: {
  results: Result[];
  selected?: string;
  onSelect: (id: string) => void;
  imported?: boolean;
}) {
  const [xKey, setX] = useState<Objective>("memory_mib");
  const [yKey, setY] = useState<Objective>("throughput");
  const [all, setAll] = useState(false);
  const [maxMemory, setMemory] = useState<number>();
  const [maxLatency, setLatency] = useState<number>();
  const [profile, setProfile] = useState("Balanced");
  const points = useMemo(() => eligible(results), [results]);
  const inside = feasible(points, {
    memory_mib: maxMemory,
    p99_us: maxLatency,
  });
  const keys = all ? objectiveKeys : [...new Set([xKey, yKey])];
  const front = paretoFront(inside, keys);
  const choice = preferred(
    paretoFront(inside, objectiveKeys),
    profiles[profile],
  );
  const current: Ranked | undefined =
    points.find((r) => r.id === selected) ?? choice;
  const shown = new Set(inside.map((r) => r.id));
  return (
    <div className="bench-view">
      <div className="controls">
        <ObjectiveSelect label="Horizontal axis" value={xKey} onChange={setX} />
        <ObjectiveSelect label="Vertical axis" value={yKey} onChange={setY} />
        <label>
          Dominance over
          <select
            value={all ? "all" : "axes"}
            onChange={(e) => setAll(e.target.value === "all")}
          >
            <option value="axes">the two plotted objectives</option>
            <option value="all">all four objectives</option>
          </select>
        </label>
        <Limit
          label="Maximum memory"
          unit="MiB"
          values={points.map((r) => r.metrics.memory_mib)}
          value={maxMemory}
          onChange={setMemory}
        />
        <Limit
          label="Maximum p99"
          unit="µs"
          values={points.map((r) => r.metrics.p99_us)}
          value={maxLatency}
          onChange={setLatency}
        />
        <label>
          Preference
          <select value={profile} onChange={(e) => setProfile(e.target.value)}>
            {Object.keys(profiles).map((p) => (
              <option key={p}>{p}</option>
            ))}
          </select>
        </label>
      </div>
      <p className="readout" aria-live="polite">
        <span data-testid="pareto-counts">
          {points.length} eligible, {inside.length} within limits,{" "}
          {front.length} non-dominated.
        </span>{" "}
        {choice
          ? "Preferred: " + choice.id + " (" + describe(choice.config) + ")."
          : "No configuration satisfies the limits."}
      </p>
      <Scatter
        points={points}
        xKey={xKey}
        yKey={yKey}
        front={new Set(front.map((r) => r.id))}
        excluded={
          new Set(points.filter((r) => !shown.has(r.id)).map((r) => r.id))
        }
        preferredId={choice?.id}
        selected={current?.id}
        onSelect={onSelect}
      />
      <label className="pick-result">
        Inspect a configuration
        <select
          value={current?.id ?? ""}
          onChange={(e) => onSelect(e.target.value)}
        >
          {points.map((r) => (
            <option key={r.id} value={r.id}>
              {r.id}
              {front.includes(r) ? " (non-dominated)" : ""}
              {shown.has(r.id) ? "" : " (violates a limit)"}
            </option>
          ))}
        </select>
      </label>
      {current && (
        <div className="scroll" tabIndex={0}>
          <table>
            <caption>
              {current.id} <Badge imported={imported} />
            </caption>
            <tbody>
              {objectiveKeys.map((k) => (
                <tr key={k}>
                  <td>{objectives[k].label}</td>
                  <td>{show(current.metrics[k], k)}</td>
                </tr>
              ))}
              {Object.entries(current.config).map(([k, v]) => (
                <tr key={k}>
                  <td>{k}</td>
                  <td>{String(v)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export function ParetoExplorer() {
  const [id, setId] = useState(workloads[0].id);
  const [selected, setSelected] = useState<string>();
  const data = useMemo(() => study(workloads.find((w) => w.id === id)!), [id]);
  return (
    <figure className="demo bench-opt not-prose" aria-label="Pareto explorer">
      <figcaption>
        <strong>Pareto explorer</strong>
        <Badge />
      </figcaption>
      <div className="body">
        <div className="controls">
          <label>
            Workload
            <select
              value={id}
              onChange={(e) => {
                setId(e.target.value);
                setSelected(undefined);
              }}
            >
              {workloads.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.label}
                </option>
              ))}
            </select>
          </label>
        </div>
        <ParetoView
          key={id}
          results={data.results}
          selected={selected}
          onSelect={setSelected}
        />
        <p className="takeaway">
          Values come from an invented cost model, not from measurements. The
          dashed line connects non-dominated points for reading; no
          configuration exists between them.
        </p>
      </div>
    </figure>
  );
}
