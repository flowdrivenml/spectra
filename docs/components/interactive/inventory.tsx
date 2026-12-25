"use client";
import { useState } from "react";
import {
  components,
  origins,
  sourceUrl,
  targets,
  type Component,
} from "@/data/components";

const filters: [string, (c: Component) => string][] = [
  ["Repository", (c) => origins[c.origin]],
  ["Category", (c) => c.category],
  ["Classification", (c) => c.classification],
  ["Maturity", (c) => c.maturity],
];

export function ComponentMatrix() {
  const [chosen, setChosen] = useState<Record<string, string>>({});
  const shown = components.filter((c) =>
    filters.every(([name, get]) => !chosen[name] || get(c) === chosen[name]),
  );
  return (
    <div className="inventory not-prose">
      <div className="inventory-filters">
        {filters.map(([name, get]) => (
          <label key={name}>
            {name}
            <select
              value={chosen[name] ?? ""}
              onChange={(e) => setChosen({ ...chosen, [name]: e.target.value })}
            >
              <option value="">All</option>
              {[...new Set(components.map(get))].map((value) => (
                <option key={value}>{value}</option>
              ))}
            </select>
          </label>
        ))}
        <p aria-live="polite" data-testid="inventory-count">
          {shown.length} of {components.length} components
        </p>
      </div>
      <ul>
        {shown.map((c) => (
          <li key={c.name}>
            <details>
              <summary>
                <strong>{c.name}</strong>
                <span className="tag" data-origin={c.origin}>
                  {origins[c.origin]}
                </span>
                <span className="tag">{c.classification}</span>
                <span className="maturity">{c.maturity}</span>
              </summary>
              <dl>
                <dt>Existing capability</dt>
                <dd>{c.capability}</dd>
                <dt>Proposed approach</dt>
                <dd>{c.approach}</dd>
                <dt>Destination</dt>
                <dd>{c.target ? targets[c.target] : "Outside Spectra"}</dd>
                <dt>Required changes</dt>
                <dd>{c.changes}</dd>
                <dt>Dependencies</dt>
                <dd>{c.depends}</dd>
                <dt>Limitations</dt>
                <dd>{c.limits}</dd>
                <dt>Open question</dt>
                <dd>{c.question}</dd>
                <dt>Source</dt>
                <dd>
                  {c.files.length
                    ? c.files.map((file) => (
                        <a key={file} href={sourceUrl(c.origin, file)}>
                          {file}
                        </a>
                      ))
                    : "Private design drafts; concepts only."}
                </dd>
              </dl>
            </details>
          </li>
        ))}
      </ul>
    </div>
  );
}
