"use client";
import Link from "next/link";
import { useMemo, useState } from "react";
import {
  allowed,
  clockDomain,
  closure,
  complexity,
  filter,
  index,
  inputKinds,
  noFilters,
  requiredInputs,
  users,
  type Entry,
  type Filters,
  type Index,
} from "@/lib/features/catalogue";

const PAGE = 30;
const streams = inputKinds.filter((k) => k !== "features");
const distinct = (values: string[]) =>
  [...new Set(values)].filter(Boolean).sort();

type Data = {
  all: Index;
  /** Titles of every features page, including ones that are not entries. */
  pages: Record<string, string>;
  dependents: Map<string, string[]>;
  operatorUsers: Map<string, string[]>;
  inspect: (node: string) => void;
};

function Page({ data, id }: { data: Data; id: string }) {
  return data.pages[id] ? (
    <Link href={`/features/${id}/`} prefetch={false}>
      {data.pages[id]}
    </Link>
  ) : (
    <span>{id} (no page yet)</span>
  );
}

function Pages({ data, ids }: { data: Data; ids: string[] }) {
  if (!ids.length) return <span>none</span>;
  return (
    <ul>
      {ids.map((id) => (
        <li key={id}>
          <Page data={data} id={id} />
        </li>
      ))}
    </ul>
  );
}

function Select({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: readonly string[];
  onChange: (v: string) => void;
}) {
  return (
    <label>
      {label}
      <select value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">Any</option>
        {options.map((o) => (
          <option key={o} value={o}>
            {o}
          </option>
        ))}
      </select>
    </label>
  );
}

function Card({ entry: e, data }: { entry: Entry; data: Data }) {
  const [open, setOpen] = useState(false);
  const facts = [
    ["Needs", requiredInputs(data.all, e.id).join(", ") || "not stated"],
    ["Output", e.output],
    ["Incremental", e.incremental],
    ["Time", e.time],
    ["Memory", e.memory],
    ["Clock", e.clock],
    ["Provenance", e.provenance],
    ["Fitted parameters", e.fitted],
    ["Implementation", e.implementation],
    ["Review", e.review],
  ];
  return (
    <li className="feat-card">
      <h3>
        <Link href={`/features/${e.id}/`} prefetch={false}>
          {e.title}
        </Link>
        <small>
          {e.family} · {e.kind}
        </small>
      </h3>
      <p>{e.description}</p>
      {e.preview && (
        <div
          className="feat-math"
          tabIndex={0}
          dangerouslySetInnerHTML={{ __html: e.preview }}
        />
      )}
      <dl className="feat-facts">
        {facts.map(([name, value]) => (
          <div key={name}>
            <dt>{name}</dt>
            <dd>{value || "—"}</dd>
          </div>
        ))}
      </dl>
      <details onToggle={(event) => setOpen(event.currentTarget.open)}>
        <summary>Dependencies and reuse</summary>
        {open && (
          <>
            <p>Operators: {e.operators.length ? "" : "none declared"}</p>
            {e.operators.length > 0 && (
              <Pages
                data={data}
                ids={e.operators.map((o) => "operators/" + o)}
              />
            )}
            <p>Depends on:</p>
            <Pages data={data} ids={e.depends} />
            <p>Used by:</p>
            <Pages data={data} ids={data.dependents.get(e.id) ?? []} />
            <button type="button" onClick={() => data.inspect(e.id)}>
              Open in dependency view
            </button>
          </>
        )}
      </details>
    </li>
  );
}

/** Indented dependencies; a repeated node is named once and not expanded again. */
function Tree({ data, id }: { data: Data; id: string }) {
  const seen = new Set<string>([id]);
  const walk = (at: string): React.ReactNode => {
    const e = data.all.get(at);
    if (!e) return null;
    const children = [
      ...e.depends,
      ...e.operators.map((o) => "operators/" + o),
    ].filter((c) => c !== at);
    if (!children.length) return null;
    return (
      <ul>
        {children.map((c) => {
          const repeated = seen.has(c);
          seen.add(c);
          return (
            <li key={c}>
              <Page data={data} id={c} />
              {repeated ? " (shown above)" : walk(c)}
            </li>
          );
        })}
      </ul>
    );
  };
  return walk(id) ?? <p>No declared dependencies or operators.</p>;
}

function Dependencies({
  data,
  node,
  setNode,
}: {
  data: Data;
  node: string;
  setNode: (v: string) => void;
}) {
  const options = [...data.all.values()];
  const isOperator = node.startsWith("operator:");
  const operator = node.slice("operator:".length);
  const direct = isOperator
    ? (data.operatorUsers.get(operator) ?? [])
    : (data.dependents.get(node) ?? []);
  const shared = isOperator
    ? []
    : (data.all.get(node)?.operators ?? []).map(
        (o) =>
          [
            o,
            (data.operatorUsers.get(o) ?? []).filter((id) => id !== node),
          ] as const,
      );
  const ranked = (map: Map<string, string[]>) =>
    [...map].sort((a, b) => b[1].length - a[1].length).slice(0, 15);
  return (
    <>
      <div className="lab-controls">
        <label>
          Inspect a feature or operator
          <select value={node} onChange={(e) => setNode(e.target.value)}>
            <option value="">Choose…</option>
            <optgroup label="Operators">
              {[...data.operatorUsers.keys()].sort().map((o) => (
                <option key={o} value={"operator:" + o}>
                  {o}
                </option>
              ))}
            </optgroup>
            <optgroup label="Features">
              {options.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.title} ({e.family})
                </option>
              ))}
            </optgroup>
          </select>
        </label>
      </div>
      {node && (
        <div className="lab-panels feat-graph">
          {!isOperator && (
            <section>
              <h4>Built from</h4>
              <p>
                <Page data={data} id={node} />
              </p>
              <Tree data={data} id={node} />
            </section>
          )}
          <section>
            <h4>Used directly by ({direct.length})</h4>
            {isOperator && (
              <p>
                <Page data={data} id={"operators/" + operator} />
              </p>
            )}
            <Pages data={data} ids={direct} />
          </section>
          {!isOperator && (
            <section>
              <h4>Shares an operator with</h4>
              {!shared.length && <p>No operators declared.</p>}
              {shared.map(([o, ids]) => (
                <details key={o}>
                  <summary>
                    {o} ({ids.length})
                  </summary>
                  <Pages data={data} ids={ids} />
                </details>
              ))}
            </section>
          )}
        </div>
      )}
      <div className="lab-panels">
        {(
          [
            ["Most shared operators", data.operatorUsers, "operator:"],
            ["Most reused features", data.dependents, ""],
          ] as const
        ).map(([title, map, prefix]) => (
          <section key={title}>
            <h4>{title}</h4>
            {!map.size && <p>None declared yet.</p>}
            <ul className="feat-ranked">
              {ranked(map).map(([key, ids]) => (
                <li key={key}>
                  <button type="button" onClick={() => setNode(prefix + key)}>
                    {prefix ? key : (data.all.get(key)?.title ?? key)}
                  </button>{" "}
                  {ids.length}
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </>
  );
}

export default function Catalogue({
  entries,
  pages,
}: {
  entries: Entry[];
  pages: Record<string, string>;
}) {
  const [filters, setFilters] = useState<Filters>(noFilters);
  const [limit, setLimit] = useState(PAGE);
  const [view, setView] = useState<"list" | "graph">("list");
  const [node, setNode] = useState("");
  const data = useMemo<Data>(() => {
    const all = index(entries);
    return {
      all,
      pages,
      dependents: users(all, "depends"),
      operatorUsers: users(all, "operators"),
      inspect: (id) => {
        setNode(id);
        setView("graph");
      },
    };
  }, [entries, pages]);
  const found = useMemo(() => filter(data.all, filters), [data, filters]);
  const set = (next: Partial<Filters>) => {
    setFilters((f) => ({ ...f, ...next }));
    setLimit(PAGE);
  };
  const preset = (next: Partial<Filters>) => {
    setFilters({ ...noFilters, ...next });
    setLimit(PAGE);
    setView("list");
  };
  const absorption = [
    "liquidity/absorption-impulse",
    "sampling/absorption-impulse",
  ].find((id) => data.all.has(id) || pages[id]);
  const presets: [string, Partial<Filters>][] = [
    ["Trades only", { available: ["trades"] }],
    ["Needs L2", { requires: "l2" }],
    ["Incremental", { incremental: "yes" }],
    ["Needs fitting", { fitted: "yes" }],
    ["Price-indexed vectors", { output: "vector" }],
    absorption
      ? ["Depends on absorption", { dependsOn: absorption }]
      : ["Mentions absorption", { text: "absorption" }],
    ["Original Spectra research", { provenance: "spectra-research" }],
    ["Toxicflow implementation", { implementation: "toxicflow" }],
    ["Not yet reviewed", { review: "unreviewed" }],
  ];
  const options = (key: keyof Entry) =>
    distinct(entries.map((e) => String(e[key])));
  const selects: [keyof Filters, string, readonly string[]][] = [
    ["family", "Family", options("family")],
    ["kind", "Kind", allowed.kind],
    ["requires", "Requires data", streams],
    ["operator", "Operator", distinct(entries.flatMap((e) => e.operators))],
    ["dependsOn", "Depends on", [...data.dependents.keys()].sort()],
    [
      "time",
      "Time complexity",
      distinct(entries.map((e) => complexity(e.time))),
    ],
    [
      "memory",
      "Memory complexity",
      distinct(entries.map((e) => complexity(e.memory))),
    ],
    ["output", "Output", allowed.output],
    ["incremental", "Incremental", allowed.incremental],
    [
      "clock",
      "Update clock",
      distinct(entries.map((e) => clockDomain(e.clock))),
    ],
    ["provenance", "Provenance", allowed.provenance],
    ["implementation", "Implementation", allowed.implementation],
    ["review", "Mathematical review", options("review")],
    ["fitted", "Fitted parameters", allowed.fitted],
  ];
  return (
    <div className="lab feat feat-catalogue not-prose">
      <div className="lab-playback" role="group" aria-label="View">
        <button
          type="button"
          aria-pressed={view === "list"}
          onClick={() => setView("list")}
        >
          Catalogue
        </button>
        <button
          type="button"
          aria-pressed={view === "graph"}
          onClick={() => setView("graph")}
        >
          Dependency view
        </button>
      </div>
      {view === "graph" ? (
        <Dependencies data={data} node={node} setNode={setNode} />
      ) : (
        <>
          <div className="lab-controls">
            <label className="lab-scrub">
              Search name, description or alias
              <input
                type="search"
                className="feat-sequence"
                value={filters.text}
                onChange={(e) => set({ text: e.target.value })}
              />
            </label>
          </div>
          <div
            className="lab-playback"
            role="group"
            aria-label="Common questions"
          >
            {presets.map(([name, next]) => (
              <button key={name} type="button" onClick={() => preset(next)}>
                {name}
              </button>
            ))}
            <button type="button" onClick={() => preset({})}>
              Clear filters
            </button>
          </div>
          <fieldset>
            <legend>Computable with only these data</legend>
            {streams.map((s) => (
              <label key={s}>
                <input
                  type="checkbox"
                  checked={filters.available.includes(s)}
                  onChange={(e) =>
                    set({
                      available: e.target.checked
                        ? [...filters.available, s]
                        : filters.available.filter((x) => x !== s),
                    })
                  }
                />{" "}
                {s}
              </label>
            ))}
            <p>
              Dependencies are followed. Trades also provide bars; an L2 book
              also provides quotes.
            </p>
          </fieldset>
          <details className="lab-settings">
            <summary>More filters</summary>
            <div className="lab-params">
              {selects.map(([key, label, values]) => (
                <Select
                  key={key}
                  label={label}
                  value={String(filters[key])}
                  options={values}
                  onChange={(v) => set({ [key]: v })}
                />
              ))}
            </div>
          </details>
          <p className="feat-value" role="status">
            <output>{found.length}</output> of {entries.length} entries
          </p>
          <ul className="feat-cards">
            {found.slice(0, limit).map((e) => (
              <Card key={e.id} entry={e} data={data} />
            ))}
          </ul>
          {found.length > limit && (
            <button type="button" onClick={() => setLimit(limit + PAGE)}>
              Show {Math.min(PAGE, found.length - limit)} more
            </button>
          )}
        </>
      )}
    </div>
  );
}
