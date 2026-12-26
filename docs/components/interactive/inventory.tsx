"use client";
import { useState } from "react";
import Link from "next/link";
import {
  components,
  counts,
  decisionHref,
  decisions,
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

const planning: typeof filters = [
  ["Priority", (c) => c.priority],
  ["Complexity", (c) => c.complexity],
  ["Destination", (c) => (c.target ? targets[c.target] : "Outside Spectra")],
];

export function ComponentMatrix() {
  const [chosen, setChosen] = useState<Record<string, string>>({});
  const shown = components.filter((c) =>
    [...filters, ...planning].every(
      ([name, get]) => !chosen[name] || get(c) === chosen[name],
    ),
  );
  const select = ([name, get]: (typeof filters)[number]) => (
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
  );
  return (
    <div className="inventory not-prose">
      <div className="inventory-filters">
        {filters.map(select)}
        <p aria-live="polite" data-testid="inventory-count">
          {shown.length} of {counts.total} components
        </p>
      </div>
      <p className="inventory-totals">
        {counts.contributing} could contribute to Spectra; {counts.external}{" "}
        remain external.
      </p>
      <details className="inventory-more">
        <summary>Planning filters</summary>
        <div className="inventory-filters">{planning.map(select)}</div>
      </details>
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
                <dt>Proposed priority</dt>
                <dd>{c.priority}</dd>
                <dt>Destination</dt>
                <dd>{c.target ? targets[c.target] : "Outside Spectra"}</dd>
                <dt>Integration requirements</dt>
                <dd>{c.changes}</dd>
                <dt>Integration complexity</dt>
                <dd>
                  {c.complexity}. {c.why}
                </dd>
                <dt>Dependencies</dt>
                <dd>{c.depends}</dd>
                <dt>Required verification</dt>
                <dd>{c.verification}</dd>
                <dt>Limitations</dt>
                <dd>{c.limits}</dd>
                <dt>Open question</dt>
                <dd>{c.question}</dd>
                {c.decisions.length > 0 && (
                  <>
                    <dt>Decisions</dt>
                    <dd>
                      {c.decisions.map((id) => (
                        <Link key={id} href={decisionHref(id)}>
                          {id} {decisions[id]}
                        </Link>
                      ))}
                    </dd>
                  </>
                )}
                <dt>Documentation</dt>
                <dd>
                  {c.docs.map((route) => (
                    <Link key={route} href={`/${route}/`}>
                      {route}
                    </Link>
                  ))}
                </dd>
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
