"use client";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import {
  Background,
  BaseEdge,
  Controls,
  ReactFlow,
  type EdgeProps,
  type ReactFlowInstance,
  type Node,
} from "@xyflow/react";
import type { GraphSpec } from "@/data/graphs";
import { basePath } from "@/lib/site.mjs";
import { closure } from "@/lib/graph";
import { arrange, type RoutedEdge } from "./layout";

function Route({ id, data, label, markerEnd }: EdgeProps<RoutedEdge>) {
  if (!data) return null;
  const path = data.points
    .map(({ x, y }, i) => (i ? "L" : "M") + x + " " + y)
    .join(" ");
  return (
    <BaseEdge
      id={id}
      path={path}
      label={label}
      labelX={data.x}
      labelY={data.y}
      markerEnd={markerEnd}
    />
  );
}
const edgeTypes = { route: Route };
const fit = { padding: 0.04, maxZoom: 1.1 };

export function Graph({
  spec,
  inactive,
}: {
  spec: GraphSpec;
  inactive?: Set<string>;
}) {
  const layout = useMemo(() => arrange(spec), [spec]);
  const [focus, setFocus] = useState("");
  const [narrow, setNarrow] = useState(false);
  const [showCanvas, setShowCanvas] = useState<boolean>();
  const [api, setApi] = useState<ReactFlowInstance<Node, RoutedEdge>>();
  const id = useId().replace(/\W/g, "");
  const box = useRef<HTMLElement>(null);
  const canvasBox = useRef<HTMLDivElement>(null);
  const canvas = showCanvas ?? !narrow;

  useEffect(() => {
    const observer = new ResizeObserver(([entry]) =>
      setNarrow(entry.contentRect.width < 560),
    );
    observer.observe(box.current!);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    if (!api || !canvasBox.current) return;
    const observer = new ResizeObserver(() => void api.fitView(fit));
    observer.observe(canvasBox.current);
    return () => observer.disconnect();
  }, [api]);

  const up = closure(spec.edges, focus, true);
  const down = closure(spec.edges, focus, false);
  const state = (node: string) =>
    [
      "k-" + spec.nodes[node].kind,
      inactive?.has(node) ? "inactive" : "",
      !focus
        ? ""
        : focus === node
          ? "chosen"
          : up.has(node) || down.has(node)
            ? ""
            : "unrelated",
    ].join(" ");
  const nodes = layout.nodes.map((node) => ({
    ...node,
    className: state(node.id),
  }));
  const edges = layout.edges.map((edge) => ({
    ...edge,
    className: [
      edge.className,
      inactive?.has(edge.source) || inactive?.has(edge.target) ? "faded" : "",
      !focus ||
      (up.has(edge.source) && up.has(edge.target)) ||
      (down.has(edge.source) && down.has(edge.target))
        ? ""
        : "unrelated",
    ].join(" "),
  }));
  const selected = focus ? spec.nodes[focus] : undefined;
  const names = (ids: string[]) =>
    ids.map((n) => spec.nodes[n].label).join(", ") || "none";
  const reset = () => {
    setFocus("");
    void api?.fitView(fit);
  };
  const height = Math.max(
    300,
    Math.min(spec.height ?? layout.height + 40, 900),
  );
  return (
    <figure className="graph not-prose" ref={box} aria-label={spec.title}>
      <figcaption>
        <strong>{spec.title}</strong>
        <button
          type="button"
          onClick={() => {
            setShowCanvas(!canvas);
            setApi(undefined);
          }}
        >
          {canvas ? "List view" : "Graph view"}
        </button>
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
      </figcaption>
      <p className="takeaway">{spec.caption}</p>
      <label className="focus">
        Inspect
        <select value={focus} onChange={(e) => setFocus(e.target.value)}>
          <option value="">Nothing selected</option>
          {Object.entries(spec.nodes).map(([key, node]) => (
            <option key={key} value={key}>
              {node.label}
            </option>
          ))}
        </select>
      </label>
      {canvas ? (
        <div className="canvas" ref={canvasBox} style={{ height }}>
          <ReactFlow
            id={id}
            nodes={nodes}
            edges={edges}
            edgeTypes={edgeTypes}
            onInit={setApi}
            fitView
            fitViewOptions={fit}
            minZoom={0.15}
            maxZoom={2.5}
            onNodeClick={(_, node) =>
              setFocus(node.id === focus ? "" : node.id)
            }
            nodesDraggable={false}
            nodesFocusable={false}
            edgesFocusable={false}
            nodesConnectable={false}
            elementsSelectable={false}
            deleteKeyCode={null}
            zoomOnScroll={false}
            preventScrolling={false}
          >
            <Background id={id} gap={22} size={1} color="var(--line)" />
            <Controls showInteractive={false} onFitView={reset} />
          </ReactFlow>
        </div>
      ) : (
        <div className="node-list">
          {Object.entries(spec.nodes).map(([key, node]) => (
            <button
              type="button"
              key={key}
              data-kind={node.kind}
              className={inactive?.has(key) ? "inactive" : ""}
              aria-pressed={focus === key}
              onClick={() => setFocus(focus === key ? "" : key)}
            >
              {node.label}
            </button>
          ))}
        </div>
      )}
      {selected && (
        <div className="node-info" aria-live="polite">
          <strong>{selected.label}</strong>
          <p>{selected.summary}</p>
          <dl>
            {selected.inputs && (
              <>
                <dt>Inputs</dt>
                <dd>{selected.inputs}</dd>
              </>
            )}
            {selected.outputs && (
              <>
                <dt>Outputs</dt>
                <dd>{selected.outputs}</dd>
              </>
            )}
            {selected.history && (
              <>
                <dt>History</dt>
                <dd>{selected.history}</dd>
              </>
            )}
            <dt>Depends on</dt>
            <dd>{names([...up].filter((n) => n !== focus))}</dd>
            <dt>Feeds</dt>
            <dd>{names([...down].filter((n) => n !== focus))}</dd>
          </dl>
          {selected.href && (
            <p>
              <a href={basePath + selected.href}>Read more →</a>
            </p>
          )}
        </div>
      )}
      <details>
        <summary>Read connections as text</summary>
        <ul>
          {spec.edges.map(([from, to, label]) => (
            <li key={from + to}>
              {[spec.nodes[from].label, label, spec.nodes[to].label]
                .filter(Boolean)
                .join(" → ")}
            </li>
          ))}
        </ul>
      </details>
    </figure>
  );
}
