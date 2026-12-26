"use client";
import { useState } from "react";
import {
  built,
  engineDependencies,
  targets,
  type Target,
} from "@/data/composition";
import { closure } from "@/lib/graph";
import {
  SpectraDiagram,
  type DiagramEdge,
  type DiagramNode,
} from "../diagrams/spectra";

const ids = Object.keys(targets) as Target[];
// closure() walks edges from need to user.
const forward = engineDependencies.map(([a, b]) => [b, a] as [string, string]);

const nodes: Record<string, DiagramNode> = Object.fromEntries(
  ids.map((id) => [
    id,
    { label: targets[id], tag: built[id] ? "partly built" : "proposed" },
  ]),
);
const edges: DiagramEdge[] = forward.map(([a, b]) => [a, b]);

export function Composition() {
  const [selected, setSelected] = useState<Target>();
  const below = closure(forward, selected ?? "", true);
  const above = closure(forward, selected ?? "", false);
  const inactive = new Set(
    selected ? ids.filter((id) => !below.has(id) && !above.has(id)) : [],
  );
  const names = (set: Set<string>) =>
    [...set]
      .filter((id) => id !== selected)
      .map((id) => targets[id as Target])
      .join(", ") || "none";
  return (
    <>
      <SpectraDiagram
        title="Engine components"
        caption="Select a component to trace what it needs and what builds on it."
        nodes={nodes}
        edges={edges}
        inactive={inactive}
        selected={selected}
        onSelect={(id) =>
          setSelected(selected === id ? undefined : (id as Target))
        }
      />
      <p aria-live="polite" data-testid="composition-detail">
        {selected
          ? `${targets[selected]} depends on: ${names(below)}. Built on it: ${names(above)}.`
          : "Nothing selected."}
      </p>
    </>
  );
}
