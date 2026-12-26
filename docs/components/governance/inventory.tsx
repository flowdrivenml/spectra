"use client";
import { useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import { repository } from "@/lib/site.mjs";
import {
  area,
  automated,
  downstream,
  filter,
  leaves,
  maintainerName,
  repositoryPath,
  states,
  type Component,
  type Filters,
  type ReviewState,
  type Snapshot,
} from "@/lib/transparency";
import { State } from "./shared";

export type InventoryData = Pick<
  Snapshot,
  "components" | "maintainers" | "dimensions"
>;

/** A tracked file: its site page when it is one, otherwise the source. */
function Reference({ path }: { path: string }) {
  const page = path.match(/^docs\/content\/(.+)\.mdx?$/)?.[1];
  if (page)
    return (
      <Link href={`/${page.replace(/(^|\/)index$/, "")}/`} prefetch={false}>
        {page}
      </Link>
    );
  return <a href={repositoryPath(repository, path)}>{path}</a>;
}

function List({ items }: { items: React.ReactNode[] }) {
  if (!items.length) return <>None recorded</>;
  return (
    <ul>
      {items.map((item, i) => (
        <li key={i}>{item}</li>
      ))}
    </ul>
  );
}

function Details({
  component: c,
  data,
  open,
}: {
  component: Component;
  data: InventoryData;
  open: (id: string) => void;
}) {
  const dimension = (id: string) =>
    data.dimensions.find((d) => d.id === id)?.name ?? id;
  const link = (id: string) => (
    <button type="button" className="gov-link" onClick={() => open(id)}>
      {id}
    </button>
  );
  const affected = downstream(data.components, c.id);
  const p = c.provenance;
  const rows: [string, React.ReactNode][] = [
    [
      "Criticality",
      <>
        {c.criticality}
        {c.criticality !== c.declared_criticality &&
          ` (declared ${c.declared_criticality})`}
        {c.escalations.length > 0 && `. ${c.escalations.join("; ")}`}
      </>,
    ],
    ["Implementation", c.implementation],
    ["Size", `${c.files} files, ${c.lines} lines, ${c.test_files} test files`],
    ["Implementation paths", <List key="p" items={c.paths} />],
    [
      "Specifications",
      <List
        key="s"
        items={c.specifications.map((s) => (
          <Reference key={s} path={s} />
        ))}
      />,
    ],
    [
      "Documentation",
      <List
        key="d"
        items={c.documentation.map((s) => (
          <Reference key={s} path={s} />
        ))}
      />,
    ],
    ["Depends on", <List key="u" items={c.dependencies.map(link)} />],
    [
      "Used by",
      <>
        <List items={c.dependents.map(link)} />
        {affected.length > c.dependents.length &&
          `${affected.length} components depend on it directly or indirectly.`}
      </>,
    ],
    [
      "Provenance",
      <>
        Origin: {p.origin}. Method: {p.method}.
        {p.source_repository &&
          ` From ${p.source_repository}${p.source_revision ? ` at ${p.source_revision.slice(0, 12)}` : ""}.`}
        {p.responsible && ` Responsible: ${p.responsible}.`}
        {p.note && ` ${p.note}`}
      </>,
    ],
    [
      "Automated checks",
      <>
        {automated[c.automated_verification.state]}
        {c.automated_verification.note && `. ${c.automated_verification.note}`}
      </>,
    ],
    [
      "AI review (not human review)",
      c.ai_review.records.length
        ? c.ai_review.records.join(", ")
        : "None recorded",
    ],
    [
      "Required dimensions",
      c.required_dimensions.map(dimension).join(", ") || "None",
    ],
    [
      "Completed dimensions",
      c.completed_dimensions.map(dimension).join(", ") || "None",
    ],
    [
      "Outstanding verification",
      c.outstanding_dimensions.map(dimension).join(", ") || "None required",
    ],
    ...data.maintainers.map((m): [string, React.ReactNode] => {
      const r = c.reviews[m.id];
      return [
        maintainerName(m),
        <>
          <State value={r.state} />
          <List
            items={Object.entries(r.dimensions).map(([id, s]) => (
              <span key={id}>
                {dimension(id)}: <State value={s} />
              </span>
            ))}
          />
          {r.reviewed_revision &&
            `Latest reviewed revision ${r.reviewed_revision.slice(0, 12)}.`}
        </>,
      ];
    }),
    [
      "Review history",
      <List
        key="h"
        items={c.history.map((h) => (
          <span key={h.id}>
            {h.date.slice(0, 10)} {h.reviewer}: {h.outcome} of{" "}
            {h.reviewed_revision.slice(0, 12)}
            {h.authenticated ? "" : ` (not counted: ${h.problem})`}
          </span>
        ))}
      />,
    ],
    [
      "Pull requests",
      <List
        key="r"
        items={c.pull_requests.map((n) => (
          <a key={n} href={`${repository}/pull/${n}`}>
            #{n}
          </a>
        ))}
      />,
    ],
    [
      "Issues",
      <List
        key="i"
        items={c.issues.map((n) => (
          <a key={n} href={`${repository}/issues/${n}`}>
            #{n}
          </a>
        ))}
      />,
    ],
    ["Known limitations", <List key="l" items={c.limitations} />],
    [
      "Release",
      <>
        {c.release.maturity}
        <List items={c.release.blockers} />
      </>,
    ],
  ];
  return (
    <>
      <p>{c.description}</p>
      <dl>
        {rows.map(([term, value]) => (
          <div key={term}>
            <dt>{term}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
    </>
  );
}

const labels: Record<keyof Omit<Filters, "search">, string> = {
  criticality: "Criticality",
  implementation: "Implementation",
  overall: "Review state",
  method: "Development method",
  origin: "Origin",
  area: "Area",
  queue: "Needs review by",
};

export function Inventory({
  data,
  preset = {},
}: {
  data: InventoryData;
  preset?: Filters;
}) {
  const [filters, setFilters] = useState<Filters>(preset);
  const [open, setOpen] = useState<string>();
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useId();
  const all = leaves(data.components);
  const shown = filter(data.components, filters);
  const current = all.find((c) => c.id === open);
  const options: Record<keyof typeof labels, [string, string][]> = {
    criticality: unique((c) => c.criticality),
    implementation: unique((c) => c.implementation),
    overall: [
      ["pending", "Any pending"],
      ...unique((c) => c.overall).map(([v]): [string, string] => [
        v,
        states[v as ReviewState][1],
      ]),
    ],
    method: unique((c) => c.provenance.method),
    origin: unique((c) => c.provenance.origin),
    area: unique(area),
    queue: data.maintainers.map((m) => [m.id, maintainerName(m)]),
  };
  function unique(get: (c: Component) => string): [string, string][] {
    return [...new Set(all.map(get))].sort().map((v) => [v, v]);
  }
  useEffect(() => {
    const d = dialog.current;
    if (current && d && !d.open) d.showModal();
    if (current) d?.scrollTo(0, 0);
  }, [current]);

  return (
    <div className="gov not-prose">
      <form className="gov-filters" onSubmit={(e) => e.preventDefault()}>
        <label className="gov-search">
          Search
          <input
            type="search"
            value={filters.search ?? ""}
            placeholder="name, id or path"
            onChange={(e) => setFilters({ ...filters, search: e.target.value })}
          />
        </label>
        {(Object.keys(labels) as (keyof typeof labels)[]).map((key) => (
          <label key={key}>
            {labels[key]}
            <select
              value={filters[key] ?? ""}
              onChange={(e) =>
                setFilters({ ...filters, [key]: e.target.value })
              }
            >
              <option value="">All</option>
              {options[key].map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
        ))}
        <button type="button" onClick={() => setFilters({})}>
          Clear filters
        </button>
      </form>
      <p aria-live="polite" data-testid="gov-count">
        {shown.length} of {all.length} components
      </p>
      <table className="gov-table">
        <thead>
          <tr>
            <th scope="col">Component</th>
            <th scope="col">Criticality</th>
            <th scope="col">Implementation</th>
            <th scope="col">Provenance</th>
            <th scope="col">Automated checks</th>
            {data.maintainers.map((m) => (
              <th scope="col" key={m.id}>
                {maintainerName(m)}
              </th>
            ))}
            <th scope="col">Freshness</th>
          </tr>
        </thead>
        <tbody>
          {shown.map((c) => (
            <tr key={c.id}>
              <th scope="row">
                <button
                  type="button"
                  className="gov-link"
                  aria-haspopup="dialog"
                  onClick={() => setOpen(c.id)}
                >
                  {c.name}
                </button>
                <code>{c.id}</code>
              </th>
              <td data-label="Criticality">{c.criticality}</td>
              <td data-label="Implementation">{c.implementation}</td>
              <td data-label="Provenance">
                {c.provenance.origin}, {c.provenance.method}
              </td>
              <td data-label="Automated checks">
                {automated[c.automated_verification.state]}
              </td>
              {data.maintainers.map((m) => (
                <td data-label={maintainerName(m)} key={m.id}>
                  <State value={c.reviews[m.id].state} />
                </td>
              ))}
              <td data-label="Freshness">{c.freshness.replace("_", " ")}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {!shown.length && <p>No component matches these filters.</p>}
      <dialog
        ref={dialog}
        className="gov-dialog"
        aria-labelledby={title}
        onClose={() => setOpen(undefined)}
      >
        {current && (
          <>
            <header>
              <h2 id={title}>{current.name}</h2>
              <code>{current.id}</code>
              <button type="button" onClick={() => dialog.current?.close()}>
                Close
              </button>
            </header>
            <Details component={current} data={data} open={setOpen} />
          </>
        )}
      </dialog>
    </div>
  );
}
