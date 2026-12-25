"use client";
import { useState } from "react";
import {
  components,
  origins,
  targets,
  type Component,
  type Origin,
  type Target,
} from "@/data/components";

/** How a source relates to the engine, derived from the classification. */
const relations = {
  Reuse: "extract",
  Extract: "extract",
  Adapt: "adapt",
  Redesign: "adapt",
  Reference: "reference",
  "New development": "new",
  "Remain external": "external",
} as const;
const legend = {
  extract: "Proposed extraction or reuse",
  adapt: "Potential adaptation or redesign",
  reference: "Reference only",
  new: "New development",
};
const consumers = [
  ["FinThesis", "Would call Spectra through stable interfaces."],
  ["Toxicflow", "Only if its maintainer chooses to."],
  ["Latensia", "Possible downstream consumer."],
  ["External research", "Through files and libraries."],
  ["Independent users", "No other project required."],
];

export function Composition() {
  const [source, setSource] = useState<Origin>();
  const [target, setTarget] = useState<Target>();
  const inside = components.filter((c) => c.target);
  const matches = (c: Component) =>
    (!source || c.origin === source) && (!target || c.target === target);
  const selected = source || target ? inside.filter(matches) : [];
  return (
    <figure className="composition not-prose" aria-label="Composition">
      <figcaption>
        <strong>Where Spectra would come from</strong>
        <button
          type="button"
          onClick={() => {
            setSource(undefined);
            setTarget(undefined);
          }}
        >
          Reset
        </button>
      </figcaption>
      <p>
        Select a source to see what it could contribute, or an engine component
        to see where it would come from. Everything inside Spectra is proposed.
      </p>
      <div className="composition-sources" role="group" aria-label="Sources">
        {(Object.keys(origins) as Origin[]).map((key) => (
          <button
            type="button"
            key={key}
            data-origin={key}
            aria-pressed={source === key}
            onClick={() => setSource(source === key ? undefined : key)}
          >
            <strong>{origins[key]}</strong>
            <small>
              {inside.filter((c) => c.origin === key).length} candidate
              components
            </small>
          </button>
        ))}
      </div>
      <div className="composition-core" role="group" aria-label="Spectra">
        <span>Spectra (proposed)</span>
        {(Object.keys(targets) as Target[]).map((key) => {
          const from = inside.filter(
            (c) => c.target === key && (!source || c.origin === source),
          );
          const kinds = [
            ...new Set(from.map((c) => relations[c.classification])),
          ];
          return (
            <button
              type="button"
              key={key}
              aria-pressed={target === key}
              className={from.length ? "" : "dim"}
              onClick={() => setTarget(target === key ? undefined : key)}
            >
              {targets[key]}
              <i>
                {kinds.map((kind) => (
                  <b
                    key={kind}
                    data-relation={kind}
                    title={legend[kind as keyof typeof legend]}
                  />
                ))}
              </i>
            </button>
          );
        })}
      </div>
      <ul className="composition-legend">
        {Object.entries(legend).map(([key, label]) => (
          <li key={key}>
            <b data-relation={key} />
            {label}
          </li>
        ))}
      </ul>
      <div className="composition-detail" aria-live="polite">
        {selected.length ? (
          <ul>
            {selected.map((c) => (
              <li key={c.name}>
                <b data-relation={relations[c.classification]} />
                <strong>{c.name}</strong> — {origins[c.origin]},{" "}
                {c.classification.toLowerCase()}, {c.maturity.toLowerCase()} →{" "}
                {targets[c.target!]}
              </li>
            ))}
          </ul>
        ) : (
          <p>
            {source || target
              ? "No existing source for this combination: it is new work."
              : "Nothing selected."}
          </p>
        )}
      </div>
      <div className="composition-consumers">
        <span>Optional consumers</span>
        {consumers.map(([name, how]) => (
          <div key={name}>
            <strong>{name}</strong>
            <small>{how}</small>
          </div>
        ))}
      </div>
    </figure>
  );
}
