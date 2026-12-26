"use client";
import { useMemo, useState } from "react";
import { SpectraDiagram } from "@/components/diagrams/spectra";
import { downstream, neighbourhood, type Component } from "@/lib/inventory";

export function Dependencies({ components }: { components: Component[] }) {
  const [id, setId] = useState(
    () =>
      [...components].sort(
        (a, b) => b.dependents.length - a.dependents.length,
      )[0]?.id ?? "",
  );
  const graph = useMemo(() => neighbourhood(components, id), [components, id]);
  const affected = downstream(components, id);
  const ids = new Set(components.map((c) => c.id));
  return (
    <div className="inv">
      <form
        className="inv-filters not-prose"
        onSubmit={(e) => e.preventDefault()}
      >
        <label>
          Component
          <select value={id} onChange={(e) => setId(e.target.value)}>
            {[...ids].sort().map((value) => (
              <option key={value} value={value}>
                {value}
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
          onSelect={(next) => ids.has(next) && setId(next)}
        />
      )}
      <div className="not-prose">
        {graph && graph.hiddenUses.length + graph.hiddenUsedBy.length > 0 && (
          <p>
            Not drawn: {[...graph.hiddenUses, ...graph.hiddenUsedBy].join(", ")}
            .
          </p>
        )}
        <p aria-live="polite" data-testid="inv-affected">
          A change to <code>{id}</code> returns {affected.length} other
          components to review.
        </p>
        <ul className="inv-affected">
          {affected.map((a) => (
            <li key={a}>
              <button
                type="button"
                className="inv-link"
                onClick={() => setId(a)}
              >
                {a}
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
