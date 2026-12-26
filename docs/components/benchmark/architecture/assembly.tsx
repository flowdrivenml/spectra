"use client";
import { useState } from "react";
import {
  assemble,
  reference,
  slotIds,
  slots,
  type Choice,
  type Conditions,
} from "@/lib/benchmark/assembly";

const conditions: [keyof Conditions, string][] = [
  ["unbounded", "Prices may leave any preset grid"],
  ["instruments", "Many instruments"],
  ["exact", "Bitwise equality required"],
];

export function ComponentAssembly() {
  const [choice, setChoice] = useState<Choice>(reference);
  const [when, setWhen] = useState<Conditions>({
    unbounded: true,
    instruments: false,
    exact: true,
  });
  const result = assemble(choice, when);
  return (
    <figure className="demo assembly not-prose" aria-label="Component assembly">
      <figcaption>
        <strong>Assemble a pipeline variant</strong>
        <button type="button" onClick={() => setChoice(reference)}>
          Reference variant
        </button>
      </figcaption>
      <div className="body">
        <div className="controls">
          {slotIds.map((id) => (
            <label key={id}>
              {slots[id].label}
              <select
                value={choice[id]}
                onChange={(e) => setChoice({ ...choice, [id]: e.target.value })}
              >
                {slots[id].options.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.label}
                  </option>
                ))}
              </select>
            </label>
          ))}
        </div>
        <fieldset className="assembly-conditions">
          <legend>Workload and correctness conditions</legend>
          {conditions.map(([key, text]) => (
            <label key={key}>
              <input
                type="checkbox"
                checked={when[key]}
                onChange={(e) => setWhen({ ...when, [key]: e.target.checked })}
              />
              {text}
            </label>
          ))}
        </fieldset>
        <div
          className="assembly-frame"
          data-changed={result.schedulerChanged || undefined}
        >
          <p>Scheduled by: {result.scheduler}</p>
          <ol className="assembly-stages">
            {result.stages.map((s) => (
              <li key={s.id} data-changed={s.changed || undefined}>
                <strong>{s.label}</strong>
                <span>{s.detail}</span>
                {s.changed && <em>differs from reference</em>}
              </li>
            ))}
          </ol>
        </div>
        <div aria-live="polite">
          <p data-testid="assembly-verdict" className="assembly-verdict">
            {result.valid
              ? "Admissible to benchmark; correctness is not yet established."
              : "Rejected by a compatibility constraint: it would not be benchmarked."}
          </p>
          <ul className="assembly-issues">
            {result.issues.map((i) => (
              <li key={i.text} data-level={i.level}>
                <b>{i.level}</b> {i.text}
              </li>
            ))}
          </ul>
          <dl className="assembly-effects">
            <dt>Needs a new build variant for</dt>
            <dd>{result.rebuild.join(", ") || "nothing"}</dd>
            <dt>Must be verified or measured again</dt>
            <dd>
              {result.rerun.length ? (
                <ul>
                  {result.rerun.map((r) => (
                    <li key={r}>{r}</li>
                  ))}
                </ul>
              ) : (
                "This is the reference variant."
              )}
            </dd>
          </dl>
        </div>
        <details>
          <summary>Implementations and their origin</summary>
          <ul>
            {slotIds.map((id) => {
              const o = slots[id].options.find((o) => o.id === choice[id])!;
              return (
                <li key={id}>
                  <strong>{o.label}</strong> ({o.origin}; {slots[id].binding}{" "}
                  choice). {o.note}
                </li>
              );
            })}
          </ul>
        </details>
      </div>
    </figure>
  );
}
