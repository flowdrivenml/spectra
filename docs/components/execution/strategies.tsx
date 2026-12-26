"use client";
import { useMemo, useState } from "react";
import { SpectraDiagram } from "@/components/diagrams/spectra";
import {
  describe,
  strategies,
  type StrategyId,
} from "@/lib/execution-strategies";

export function ExecutionStrategies() {
  const [id, setId] = useState<StrategyId>("S1");
  const [workers, setWorkers] = useState(3);
  const [chosen, setChosen] = useState("instrument");
  const view = useMemo(
    () => describe(id, workers, chosen),
    [id, workers, chosen],
  );
  return (
    <>
      <figure className="demo not-prose" aria-label="Execution strategy">
        <figcaption>
          <strong>Choose a strategy, workers and partitioning</strong>
          <span className="illustrative">Proposed design, not a benchmark</span>
        </figcaption>
        <div className="body">
          <div className="controls">
            <label>
              Strategy
              <select
                value={id}
                onChange={(e) => {
                  const next = e.target.value as StrategyId;
                  setId(next);
                  setChosen(strategies[next].partitions[0]);
                }}
              >
                {Object.entries(strategies).map(([key, s]) => (
                  <option key={key} value={key}>
                    {key}: {s.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Partitioning
              <select
                value={view.partition}
                onChange={(e) => setChosen(e.target.value)}
              >
                {strategies[id].partitions.map((p) => (
                  <option key={p}>{p}</option>
                ))}
              </select>
            </label>
            <label>
              Workers: {view.count}
              <input
                type="range"
                aria-label="Worker count"
                min={1}
                max={8}
                value={view.count}
                disabled={id === "S0"}
                onChange={(e) => setWorkers(Number(e.target.value))}
              />
            </label>
          </div>
          <dl aria-live="polite">
            <dt>State ownership</dt>
            <dd data-testid="state">{view.state}</dd>
            <dt>Data movement</dt>
            <dd data-testid="movement">{view.movement}</dd>
            <dt>Synchronization</dt>
            <dd data-testid="synchronization">{view.synchronization}</dd>
            <dt>Limited by</dt>
            <dd data-testid="limit">{view.limit}</dd>
          </dl>
        </div>
      </figure>
      <SpectraDiagram
        title={`${id}: ${strategies[id].name}`}
        caption="Solid links stay with one owner. Dashed links cross a thread or device boundary."
        nodes={view.nodes}
        edges={view.edges}
      />
    </>
  );
}
