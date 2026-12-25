"use client";
import { useState } from "react";
import { graphs } from "@/data/graphs";
import { closure } from "@/lib/graph";
import { Graph } from "../diagrams/graph";

const spec = graphs.computation;
const features = Object.keys(spec.nodes).filter(
  (id) => spec.nodes[id].kind === "feature",
);

export function DependencyExplorer() {
  const [chosen, setChosen] = useState(features);
  const needs = chosen.map((id) => closure(spec.edges, id, true));
  const shared = new Set(needs.flatMap((set) => [...set]));
  const separate = needs.reduce((sum, set) => sum + set.size, 0);
  const inactive = new Set(
    Object.keys(spec.nodes).filter((id) => !shared.has(id)),
  );
  return (
    <div>
      <figure className="demo not-prose">
        <figcaption>
          <strong>Choose the requested features</strong>
        </figcaption>
        <div className="body">
          <div className="feature-toggles">
            {features.map((id) => (
              <button
                type="button"
                key={id}
                aria-pressed={chosen.includes(id)}
                onClick={() =>
                  setChosen(
                    chosen.includes(id)
                      ? chosen.filter((f) => f !== id)
                      : [...chosen, id],
                  )
                }
              >
                {spec.nodes[id].label}
              </button>
            ))}
          </div>
          <dl className="stats" aria-live="polite">
            <div>
              <dt>Node evaluations, each feature alone</dt>
              <dd data-testid="separate">{separate}</dd>
            </div>
            <div>
              <dt>Distinct nodes in one shared plan</dt>
              <dd data-testid="shared">{shared.size}</dd>
            </div>
            <div>
              <dt>Duplicates removed</dt>
              <dd data-testid="removed">{separate - shared.size}</dd>
            </div>
          </dl>
          <p className="takeaway">
            These are counts of graph nodes. Nodes differ widely in cost, so the
            numbers say nothing about runtime.
          </p>
        </div>
      </figure>
      <Graph spec={spec} inactive={inactive} />
    </div>
  );
}
