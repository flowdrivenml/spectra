"use client";
import { useState } from "react";
import { scenarios, stages, stageUrl } from "@/data/scenarios";

export function PipelineScenarios() {
  const [index, setIndex] = useState(0);
  const [open, setOpen] = useState("normalize");
  const scenario = scenarios[index];
  const stage = stages.find((s) => s.id === open)!;
  return (
    <figure className="scenarios not-prose" aria-label="Pipeline scenarios">
      <figcaption>
        <strong>Which stages does your data need?</strong>
      </figcaption>
      <label>
        Starting point
        <select
          value={index}
          onChange={(e) => setIndex(Number(e.target.value))}
        >
          {scenarios.map((s, i) => (
            <option key={s.name} value={i}>
              {i + 1}. {s.name}
            </option>
          ))}
        </select>
      </label>
      <p>
        <em>{scenario.start}.</em> {scenario.note}
      </p>
      <ol>
        {stages.map((s) => {
          const runs = scenario.run.includes(s.id);
          return (
            <li key={s.id}>
              <button
                type="button"
                data-runs={runs}
                aria-pressed={open === s.id}
                onClick={() => setOpen(s.id)}
              >
                {s.name}
                <small>{runs ? "runs" : "bypassed"}</small>
              </button>
            </li>
          );
        })}
      </ol>
      <div className="node-info" aria-live="polite">
        <strong>{stage.name}</strong>
        <p>{stage.purpose}</p>
        <dl>
          <dt>Inputs</dt>
          <dd>{stage.inputs}</dd>
          <dt>Outputs</dt>
          <dd>{stage.outputs}</dd>
          <dt>Exists today</dt>
          <dd>{stage.existing}</dd>
          <dt>Proposed for Spectra</dt>
          <dd>{stage.proposed}</dd>
          <dt>Maturity</dt>
          <dd>{stage.maturity}</dd>
        </dl>
        {stage.path && (
          <p>
            <a href={stageUrl(stage.path)}>Source: {stage.path}</a>
          </p>
        )}
      </div>
    </figure>
  );
}
