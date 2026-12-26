"use client";
import { useEffect, useRef, useState } from "react";
import {
  Background,
  Controls,
  Position,
  ReactFlow,
  type Edge,
  type Node,
  type ReactFlowInstance,
} from "@xyflow/react";
import {
  components,
  origins,
  sourceUrl,
  targets,
  type Component,
  type Origin,
  type Target,
} from "@/data/components";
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
const fit = { padding: 0.03 };
const side = {
  sourcePosition: Position.Right,
  targetPosition: Position.Left,
};

export function Composition() {
  const [source, setSource] = useState<Origin>();
  const [target, setTarget] = useState<Target>();
  const [expanded, setExpanded] = useState<Target>();
  const [narrow, setNarrow] = useState(false);
  const [api, setApi] = useState<ReactFlowInstance>();
  const box = useRef<HTMLElement>(null);

  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => {
      setNarrow(entry.contentRect.width < 560);
      void api?.fitView(fit);
    });
    observer.observe(box.current!);
    return () => observer.disconnect();
  }, [api]);

  const reset = () => {
    setSource(undefined);
    setTarget(undefined);
    setExpanded(undefined);
    void api?.fitView(fit);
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

  const nodes: Node[] = [];
  const edges: Edge[] = [];
  const link = (
    from: string,
    to: string,
    relation: Relation | "consume",
    active: boolean,
  ) =>
    edges.push({
      id: from + ">" + to + relation,
      source: from,
      target: to,
      className: `rel-${relation}${active ? "" : " unrelated"}`,
    });

  sourceIds.forEach((id, i) =>
    nodes.push({
      id: "s-" + id,
      position: { x: 0, y: 60 + i * 130 },
      data: { label: origins[id] },
      className: `origin-${id}${source && source !== id ? " unrelated" : ""}`,
      type: "input",
      ...side,
    }),
  );
  let y = 0;
  for (const id of targetIds) {
    const all = inside.filter((c) => c.target === id);
    const isNew = !all.some((c) => c.origin !== "draft");
    nodes.push({
      id: "t-" + id,
      position: { x: expanded ? 660 : 420, y },
      data: { label: `${targets[id]} (${all.length})` },
      className: [
        "engine",
        isNew ? "is-new" : "",
        target === id ? "chosen" : "",
        related(id) ? "" : "unrelated",
      ].join(" "),
      ...side,
    });
    if (expanded === id) {
      all.forEach((c, i) => {
        const part = "c-" + c.name;
        nodes.push({
          id: part,
          position: { x: 270, y: y + (i - (all.length - 1) / 2) * 46 },
          data: { label: c.name },
          className: "part",
          ...side,
        });
        link(
          "s-" + c.origin,
          part,
          relations[c.classification] as Relation,
          true,
        );
        link(part, "t-" + id, relations[c.classification] as Relation, true);
      });
    } else {
      const pairs = new Set(
        all.map((c) => `${c.origin}|${relations[c.classification]}`),
      );
      for (const pair of pairs) {
        const [origin, relation] = pair.split("|") as [Origin, Relation];
        link(
          "s-" + origin,
          "t-" + id,
          relation,
          related(id) && (!source || source === origin),
        );
      }
    }
    y += 56;
  }
  consumers.forEach((c, i) => {
    nodes.push({
      id: "u-" + c.id,
      position: { x: expanded ? 1000 : 780, y: 60 + i * 110 },
      data: { label: c.name },
      className: "consumer",
      type: "output",
      ...side,
    });
    link("t-interfaces", "u-" + c.id, "consume", !source && !target);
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
      {!narrow && (
        <div className="composition-canvas">
          <ReactFlow
            id="engine-map"
            nodes={nodes}
            edges={edges}
            onInit={setApi}
            fitView
            fitViewOptions={fit}
            minZoom={0.2}
            maxZoom={2}
            onNodeClick={(_, node) => {
              const [kind, key] = [node.id[0], node.id.slice(2)];
              if (kind === "s")
                setSource(source === key ? undefined : (key as Origin));
              if (kind === "t")
                setTarget(target === key ? undefined : (key as Target));
            }}
            nodesDraggable={false}
            nodesConnectable={false}
            nodesFocusable={false}
            edgesFocusable={false}
            elementsSelectable={false}
            deleteKeyCode={null}
            zoomOnScroll={false}
            preventScrolling={false}
          >
            <Background id="engine-map" gap={22} size={1} color="var(--line)" />
            <Controls showInteractive={false} />
          </ReactFlow>
        </div>
      )}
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
