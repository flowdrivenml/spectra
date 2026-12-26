"use client";
import { useState } from "react";
import {
  check,
  metadata,
  numbers,
  profiles,
  type Choices,
  type Needs,
} from "@/lib/canonical";

const options: {
  [K in keyof Choices]: [string, Record<Choices[K], string>];
} = {
  price: ["Price", labels()],
  quantity: ["Quantity", labels()],
  accumulator: [
    "Accumulator",
    { i64: "i64", i128: "i128", decimal: "Decimal", f64: "f64" },
  ],
  metadata: [
    "Metadata",
    Object.fromEntries(
      Object.entries(metadata).map(([k, v]) => [k, v.label]),
    ) as Record<Choices["metadata"], string>,
  ],
  layout: [
    "Memory layout",
    {
      owned: "Owned records",
      borrowed: "Borrowed views",
      columnar: "Columnar batches",
      preallocated: "Preallocated ring",
    },
  ],
  execution: [
    "Execution",
    { runtime: "Runtime composition", static: "Static composition" },
  ],
};
function labels() {
  return Object.fromEntries(
    Object.entries(numbers).map(([k, v]) => [k, v.label]),
  ) as Record<Choices["price"], string>;
}
const needLabels: Record<keyof Needs, string> = {
  exact: "Exact financial results",
  dedup: "Deduplication",
  continuity: "Continuity checks",
  audit: "Audit to source",
  crossInstrument: "Cross-instrument",
  persist: "Persisted output",
};

export function RepresentationProfiles() {
  const [name, setName] = useState("throughput");
  const [choices, setChoices] = useState(profiles.throughput.choices);
  const [needs, setNeeds] = useState(profiles.throughput.needs);
  const findings = check(choices, needs);
  const rejected = findings.filter((f) => f.level === "rejected").length;
  const custom = () => setName("custom");
  const load = (key: string) => {
    setName(key);
    if (profiles[key]) {
      setChoices(profiles[key].choices);
      setNeeds(profiles[key].needs);
    }
  };
  const keys = Object.keys(options) as (keyof Choices)[];
  return (
    <figure
      className="demo not-prose"
      aria-label="Representation profile comparison"
    >
      <figcaption>
        <strong>Representation profiles</strong>
        <span className="illustrative">Proposed · no measurements</span>
      </figcaption>
      <div className="body">
        <div className="controls">
          {[...Object.keys(profiles), "custom"].map((key) => (
            <button
              key={key}
              type="button"
              aria-pressed={name === key}
              onClick={() => load(key)}
            >
              {profiles[key]?.label ?? "Custom"}
            </button>
          ))}
        </div>
        <div className="scroll">
          <table>
            <thead>
              <tr>
                <th>Choice</th>
                {Object.entries(profiles).map(([key, p]) => (
                  <th key={key}>{p.label}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {keys.map((k) => (
                <tr key={k}>
                  <td>{options[k][0]}</td>
                  {Object.entries(profiles).map(([key, p]) => (
                    <td key={key}>
                      {(options[k][1] as Record<string, string>)[p.choices[k]]}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="controls">
          {keys.map((k) => (
            <label key={k}>
              {options[k][0]}
              <select
                value={choices[k]}
                onChange={(e) => {
                  custom();
                  setChoices({ ...choices, [k]: e.target.value } as Choices);
                }}
              >
                {Object.entries(options[k][1] as Record<string, string>).map(
                  ([value, text]) => (
                    <option key={value} value={value}>
                      {text}
                    </option>
                  ),
                )}
              </select>
            </label>
          ))}
        </div>
        <div className="controls">
          {(Object.keys(needLabels) as (keyof Needs)[]).map((k) => (
            <label key={k} className="inline">
              <input
                type="checkbox"
                checked={needs[k]}
                onChange={(e) => {
                  custom();
                  setNeeds({ ...needs, [k]: e.target.checked });
                }}
              />
              {needLabels[k]}
            </label>
          ))}
        </div>
        <div aria-live="polite">
          <p data-testid="verdict">
            <strong>
              {rejected
                ? `Rejected: ${rejected} ${rejected > 1 ? "incompatibilities" : "incompatibility"}`
                : "Compatible"}
            </strong>
          </p>
          <ul className="canon-findings">
            {findings.map((f) => (
              <li key={f.text} data-level={f.level}>
                <span className="tag">{f.level}</span> {f.text}
              </li>
            ))}
          </ul>
        </div>
        <p className="takeaway">
          No profile is faster by declaration. Only a benchmark of equivalent
          pipelines on the same hardware and workload can rank them.
        </p>
      </div>
    </figure>
  );
}
