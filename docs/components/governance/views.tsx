"use client";
import { useMemo, useState } from "react";
import { SpectraDiagram } from "@/components/diagrams/spectra";
import {
  area,
  dimensionState,
  downstream,
  filter,
  leaves,
  maintainerName,
  neighbourhood,
  type Component,
} from "@/lib/transparency";
import { Legend, State } from "./shared";
import { type InventoryData } from "./inventory";

export function Matrix({ data }: { data: InventoryData }) {
  const [by, setBy] = useState("maintainers");
  const [chosen, setChosen] = useState("");
  const [level, setLevel] = useState("R0");
  const rows = filter(data.components, {
    area: chosen,
    criticality: level,
  }).filter((c) => c.implementation !== "planned");
  const areas = [...new Set(leaves(data.components).map(area))].sort();
  const used = data.dimensions.filter((d) =>
    rows.some((c) => c.required_dimensions.includes(d.id)),
  );
  const columns =
    by === "maintainers"
      ? data.maintainers.map((m) => ({
          id: m.id,
          name: maintainerName(m),
          state: (c: Component) => c.reviews[m.id].state,
        }))
      : used.map((d) => ({
          id: d.id,
          name: d.name,
          state: (c: Component) => dimensionState(c, d.id, data.maintainers),
        }));
  return (
    <div className="gov not-prose">
      <form className="gov-filters" onSubmit={(e) => e.preventDefault()}>
        <label>
          Columns
          <select value={by} onChange={(e) => setBy(e.target.value)}>
            <option value="maintainers">Maintainers</option>
            <option value="dimensions">Review dimensions</option>
          </select>
        </label>
        <label>
          Criticality
          <select value={level} onChange={(e) => setLevel(e.target.value)}>
            <option value="">All</option>
            {["R0", "R1", "R2", "R3"].map((l) => (
              <option key={l}>{l}</option>
            ))}
          </select>
        </label>
        <label>
          Area
          <select value={chosen} onChange={(e) => setChosen(e.target.value)}>
            <option value="">All</option>
            {areas.map((a) => (
              <option key={a}>{a}</option>
            ))}
          </select>
        </label>
      </form>
      <Legend />
      <p aria-live="polite">{rows.length} implemented components shown</p>
      <div
        className="gov-scroll"
        tabIndex={0}
        role="region"
        aria-label="Review matrix, scrollable"
      >
        <table className="gov-matrix">
          <thead>
            <tr>
              <th scope="col">Component</th>
              {columns.map((c) => (
                <th scope="col" key={c.id}>
                  {c.name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((c) => (
              <tr key={c.id}>
                <th scope="row">{c.id}</th>
                {columns.map((column) => (
                  <td key={column.id}>
                    <State value={column.state(c)} short />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function Dependencies({ data }: { data: InventoryData }) {
  const all = leaves(data.components);
  const [id, setId] = useState(
    () =>
      [...all].sort((a, b) => b.dependents.length - a.dependents.length)[0]
        ?.id ?? "",
  );
  const graph = useMemo(
    () => neighbourhood(data.components, id),
    [data.components, id],
  );
  const affected = downstream(data.components, id);
  const byId = new Map(all.map((c) => [c.id, c]));
  return (
    <div className="gov">
      <form
        className="gov-filters not-prose"
        onSubmit={(e) => e.preventDefault()}
      >
        <label>
          Component
          <select value={id} onChange={(e) => setId(e.target.value)}>
            {all.map((c) => (
              <option key={c.id} value={c.id}>
                {c.id}
              </option>
            ))}
          </select>
        </label>
      </form>
      {graph && (
        <SpectraDiagram
          key={id}
          title="Dependency neighbourhood"
          caption="Arrows run from a dependency to what uses it. Select a neighbour to move there."
          nodes={graph.nodes}
          edges={graph.edges}
          selected={id}
          onSelect={(next) => byId.has(next) && setId(next)}
        />
      )}
      <div className="not-prose">
        {graph && graph.hiddenUses.length + graph.hiddenUsedBy.length > 0 && (
          <p>
            Not drawn: {[...graph.hiddenUses, ...graph.hiddenUsedBy].join(", ")}
            .
          </p>
        )}
        <p aria-live="polite" data-testid="gov-affected">
          A change to <code>{id}</code> can affect the review of{" "}
          {affected.length} other components.
        </p>
        <ul className="gov-affected">
          {affected.map((a) => (
            <li key={a}>
              <button
                type="button"
                className="gov-link"
                onClick={() => setId(a)}
              >
                {a}
              </button>{" "}
              {byId.get(a) && <State value={byId.get(a)!.overall} />}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
