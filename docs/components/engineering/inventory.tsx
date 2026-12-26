"use client";
import { useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import { repository } from "@/lib/site.mjs";
import {
  area,
  checks,
  downstream,
  filter,
  repositoryPath,
  type Component,
  type Filters,
} from "@/lib/inventory";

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
  components,
  open,
}: {
  component: Component;
  components: Component[];
  open: (id: string) => void;
}) {
  const link = (id: string) => (
    <button type="button" className="inv-link" onClick={() => open(id)}>
      {id}
    </button>
  );
  const references = (paths: string[]) => (
    <List
      items={paths.map((p) => (
        <Reference key={p} path={p} />
      ))}
    />
  );
  const affected = downstream(components, c.id);
  const rows: [string, React.ReactNode][] = [
    ["Criticality", c.criticality],
    ["Implementation", c.implementation],
    ["Size", `${c.files} files, ${c.lines} lines, ${c.testFiles} test files`],
    ["Implementation paths", <List key="p" items={c.paths} />],
    ["Specifications", references(c.specifications)],
    ["Documentation", references(c.documentation)],
    ["Depends on", <List key="u" items={c.dependencies.map(link)} />],
    [
      "Used by",
      <>
        <List items={c.dependents.map(link)} />
        {affected.length > c.dependents.length &&
          `${affected.length} components depend on it directly or indirectly.`}
      </>,
    ],
    ["Implementation method", c.method],
    [
      "Automated checks",
      `${checks[c.checks]}${c.checksNote && `. ${c.checksNote}`}`,
    ],
    ["Known limitations", <List key="l" items={c.limitations} />],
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
  checks: "Automated checks",
  area: "Area",
};

export function Table({ components }: { components: Component[] }) {
  const [filters, setFilters] = useState<Filters>({});
  const [open, setOpen] = useState<string>();
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useId();
  const shown = filter(components, filters);
  const current = components.find((c) => c.id === open);
  const unique = (get: (c: Component) => string) =>
    [...new Set(components.map(get))].sort();
  const options: Record<keyof typeof labels, string[]> = {
    criticality: unique((c) => c.criticality),
    implementation: unique((c) => c.implementation),
    checks: unique((c) => c.checks),
    area: unique(area),
  };
  useEffect(() => {
    const d = dialog.current;
    if (current && d && !d.open) d.showModal();
    if (current) d?.scrollTo(0, 0);
  }, [current]);

  return (
    <div className="inv not-prose">
      <form className="inv-filters" onSubmit={(e) => e.preventDefault()}>
        <label className="inv-search">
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
              {options[key].map((value) => (
                <option key={value} value={value}>
                  {key === "checks" ? checks[value] : value}
                </option>
              ))}
            </select>
          </label>
        ))}
        <button type="button" onClick={() => setFilters({})}>
          Clear filters
        </button>
      </form>
      <p aria-live="polite" data-testid="inv-count">
        {shown.length} of {components.length} components
      </p>
      <table className="inv-table">
        <thead>
          <tr>
            <th scope="col">Component</th>
            <th scope="col">Criticality</th>
            <th scope="col">Implementation</th>
            <th scope="col">Automated checks</th>
          </tr>
        </thead>
        <tbody>
          {shown.map((c) => (
            <tr key={c.id}>
              <th scope="row">
                <button
                  type="button"
                  className="inv-link"
                  aria-haspopup="dialog"
                  onClick={() => setOpen(c.id)}
                >
                  {c.name}
                </button>
                <code>{c.id}</code>
              </th>
              <td data-label="Criticality">{c.criticality}</td>
              <td data-label="Implementation">{c.implementation}</td>
              <td data-label="Automated checks">{checks[c.checks]}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {!shown.length && <p>No component matches these filters.</p>}
      <dialog
        ref={dialog}
        className="inv-dialog"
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
            <Details
              component={current}
              components={components}
              open={setOpen}
            />
          </>
        )}
      </dialog>
    </div>
  );
}
