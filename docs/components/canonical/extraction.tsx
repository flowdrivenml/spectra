"use client";
import { useMemo, useState } from "react";
import {
  categories,
  extractions,
  flow,
  sourceHref,
  stages,
  type Extraction,
  type Stage,
} from "@/data/extraction";
import {
  SpectraDiagram,
  type DiagramEdge,
  type DiagramNode,
} from "../diagrams/spectra";

function Details({ item }: { item: Extraction }) {
  const rows: [string, string][] = [
    ["Existing responsibility", item.responsibility],
    ["Existing implementation", item.implementation],
    ["Current dependencies", item.dependencies],
    ["Guarantees", item.guarantees],
    ["Existing tests", item.tests],
    ["Reusability", item.reusability],
    ["Required modifications", item.changes],
    ["Proposed destination", item.destination],
    ["Open decision", item.open],
  ];
  return (
    <dl>
      <dt>Classification</dt>
      <dd>
        {item.category} · {item.state}
      </dd>
      <dt>Location</dt>
      <dd>
        {item.paths.map((path) => (
          <div key={path}>
            <a href={sourceHref(path)}>{path.replace("latensia:", "")}</a>
            {path.startsWith("latensia:") && " (Latensia)"}
          </div>
        ))}
      </dd>
      {rows.map(([term, value]) => (
        <div key={term} style={{ display: "contents" }}>
          <dt>{term}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Pick a FinThesis component and see where it would land. */
export function ExtractionMap() {
  const [id, setId] = useState(extractions[0].id);
  const item = extractions.find((e) => e.id === id)!;
  const nodes = useMemo(
    () =>
      Object.fromEntries(
        (Object.keys(stages) as Stage[]).map((stage) => [
          stage,
          {
            label: stages[stage],
            tag: stage === "outside" ? "External" : "Proposed",
            summary: `From FinThesis: ${
              extractions
                .filter((e) => e.stage === stage)
                .map((e) => e.name)
                .join(", ") || "nothing"
            }.`,
          } satisfies DiagramNode,
        ]),
      ),
    [],
  );
  const edges = useMemo(() => flow.map(([a, b]): DiagramEdge => [a, b]), []);
  return (
    <div className="canon not-prose">
      <label>
        FinThesis component
        <select value={id} onChange={(e) => setId(e.target.value)}>
          {categories.map((category) => (
            <optgroup key={category} label={category}>
              {extractions
                .filter((e) => e.category === category)
                .map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.name}
                  </option>
                ))}
            </optgroup>
          ))}
        </select>
      </label>
      <p aria-live="polite" data-testid="extraction-target">
        <strong>{item.name}</strong> contributes to{" "}
        <strong>{stages[item.stage]}</strong>. {item.state}.
      </p>
      <SpectraDiagram
        title="Where FinThesis components would go"
        caption="Proposed architecture. Selecting a stage lists what FinThesis contributes to it."
        nodes={nodes}
        edges={edges}
        selected={item.stage}
        onSelect={(stage) => {
          const first = extractions.find((e) => e.stage === stage);
          if (first) setId(first.id);
        }}
      />
      <div className="node-info">
        <Details item={item} />
      </div>
    </div>
  );
}

/** Every component with all of its attributes. */
export function ExtractionTable() {
  return (
    <div className="canon not-prose">
      {categories.map((category) => (
        <section key={category}>
          <h4>
            {category} (
            {extractions.filter((e) => e.category === category).length})
          </h4>
          {extractions
            .filter((e) => e.category === category)
            .map((e) => (
              <details key={e.id}>
                <summary>
                  {e.name} <span className="tag">{e.state}</span>
                </summary>
                <Details item={e} />
              </details>
            ))}
        </section>
      ))}
    </div>
  );
}
