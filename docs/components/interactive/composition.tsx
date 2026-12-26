"use client";
import { useRef, useState } from "react";
import {
  components,
  origins,
  sourceUrl,
  targets,
  type Component,
  type Origin,
  type Target,
} from "@/data/components";
import {
  SpectraDiagram,
  type DiagramEdge,
  type DiagramNode,
} from "../diagrams/spectra";
import { consumers, engineDependencies } from "@/data/composition";
import { closure } from "@/lib/graph";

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
} as const;
type Relation = keyof typeof legend;

const inside = components.filter((c) => c.target);
const sourceIds = Object.keys(origins) as Origin[];
const targetIds = Object.keys(targets) as Target[];

export function Composition() {
  const [source, setSource] = useState<Origin>();
  const [target, setTarget] = useState<Target>();
  const [expanded, setExpanded] = useState<Target>();
  const box = useRef<HTMLElement>(null);

  const reset = () => {
    setSource(undefined);
    setTarget(undefined);
    setExpanded(undefined);
  };
  const needs = closure(
    engineDependencies.map(([a, b]) => [b, a] as [string, string]),
    target ?? "",
    true,
  );
  const feeds = closure(
    engineDependencies.map(([a, b]) => [b, a] as [string, string]),
    target ?? "",
    false,
  );
  const related = (t: Target) =>
    (!target || needs.has(t) || feeds.has(t)) &&
    (!source || inside.some((c) => c.origin === source && c.target === t));

  const nodes: Record<string, DiagramNode> = {};
  const edges: DiagramEdge[] = [];
  const off = new Set<string>();
  const add = (id: string, node: DiagramNode, active = true) => {
    nodes[id] = node;
    if (!active) off.add(id);
  };
  const focus = target ? "t-" + target : source ? "s-" + source : undefined;
  const link = (from: string, to: string, relation: Relation | "consume") => {
    const lit = from === focus || to === focus;
    edges.push([
      from,
      to,
      lit && relation !== "consume" ? legend[relation] : undefined,
      relation === "consume",
    ]);
  };

  sourceIds.forEach((id) =>
    add("s-" + id, { label: origins[id] }, !source || source === id),
  );
  for (const id of targetIds) {
    const all = inside.filter((c) => c.target === id);
    const isNew = !all.some((c) => c.origin !== "draft");
    add(
      "t-" + id,
      {
        label: `${targets[id]} (${all.length})`,
        tag: isNew ? "no existing code" : undefined,
      },
      related(id),
    );
    if (expanded === id) {
      all.forEach((c) => {
        const part = "c-" + c.name;
        add(part, { label: c.name });
        link("s-" + c.origin, part, relations[c.classification] as Relation);
        link(part, "t-" + id, relations[c.classification] as Relation);
      });
    } else {
      const pairs = new Map(
        all.map((c) => [c.origin, relations[c.classification] as Relation]),
      );
      for (const [origin, relation] of pairs)
        link("s-" + origin, "t-" + id, relation);
    }
  }
  consumers.forEach((c) => {
    add("u-" + c.id, { label: c.name });
    link("t-interfaces", "u-" + c.id, "consume");
  });

  const selected =
    source || target
      ? inside.filter(
          (c) =>
            (!source || c.origin === source) &&
            (!target || c.target === target),
        )
      : [];
  const names = (set: Set<string>) =>
    [...set]
      .filter((t) => t !== target)
      .map((t) => targets[t as Target])
      .join(", ") || "none";
  const entry = (c: Component) => (
    <li key={c.name}>
      <b data-relation={relations[c.classification]} />
      <strong>{c.name}</strong> — {origins[c.origin]},{" "}
      {c.classification.toLowerCase()}, {c.maturity.toLowerCase()} →{" "}
      {targets[c.target!]}
      {c.files.slice(0, 3).map((file) => (
        <a key={file} href={sourceUrl(c.origin, file)}>
          {file.split("/").pop()}
        </a>
      ))}
    </li>
  );

  return (
    <figure
      className="composition not-prose"
      ref={box}
      aria-label="Composition"
    >
      <figcaption>
        <strong>Where Spectra would come from</strong>
        <span>
          <button type="button" onClick={reset}>
            Reset
          </button>
          <button
            type="button"
            onClick={() =>
              document.fullscreenElement
                ? document.exitFullscreen()
                : box.current?.requestFullscreen?.()
            }
          >
            Full screen
          </button>
        </span>
      </figcaption>
      <p>
        Select a source to see what it could contribute, or an engine component
        to trace what it needs and what builds on it. Everything inside Spectra
        is proposed; numbers count candidate contributions.
      </p>
      <div className="composition-sources" role="group" aria-label="Sources">
        {sourceIds.map((key) => (
          <button
            type="button"
            key={key}
            data-origin={key}
            aria-pressed={source === key}
            onClick={() => setSource(source === key ? undefined : key)}
          >
            <strong>{origins[key]}</strong>
            <small>
              {inside.filter((c) => c.origin === key).length} contributing,{" "}
              {components.filter((c) => c.origin === key && !c.target).length}{" "}
              remaining external
            </small>
          </button>
        ))}
      </div>
      <div className="composition-pick">
        <label>
          Engine component
          <select
            value={target ?? ""}
            onChange={(e) =>
              setTarget((e.target.value || undefined) as Target | undefined)
            }
          >
            <option value="">Nothing selected</option>
            {targetIds.map((t) => (
              <option key={t} value={t}>
                {targets[t]}
              </option>
            ))}
          </select>
        </label>
        {target && (
          <button
            type="button"
            onClick={() =>
              setExpanded(expanded === target ? undefined : target)
            }
          >
            {expanded === target ? "Collapse" : "Expand"} {targets[target]}
          </button>
        )}
      </div>
      <SpectraDiagram
        title="Sources and engine components"
        nodes={nodes}
        edges={edges}
        inactive={off}
        selected={focus}
        onSelect={(node) => {
          const [kind, key] = [node[0], node.slice(2)];
          if (kind === "s")
            setSource(source === key ? undefined : (key as Origin));
          if (kind === "t")
            setTarget(target === key ? undefined : (key as Target));
        }}
      />
      <ul className="composition-legend">
        {Object.entries(legend).map(([key, label]) => (
          <li key={key}>
            <b data-relation={key} />
            {label}
          </li>
        ))}
        <li>Dashed outline: no existing code</li>
        <li>Thin grey: optional consumption</li>
      </ul>
      <div className="composition-detail" aria-live="polite">
        {target && (
          <p>
            <strong>{targets[target]}</strong> would depend on: {names(needs)}.
            Built on it: {names(feeds)}.
          </p>
        )}
        {selected.length ? (
          <ul>{selected.map(entry)}</ul>
        ) : (
          <p>
            {source || target
              ? "No existing source for this combination: it is new work."
              : "Nothing selected."}
          </p>
        )}
      </div>
      <details>
        <summary>Consumers</summary>
        <ul>
          {consumers.map((c) => (
            <li key={c.id}>
              <strong>{c.name}.</strong> {c.how}
            </li>
          ))}
        </ul>
      </details>
    </figure>
  );
}
