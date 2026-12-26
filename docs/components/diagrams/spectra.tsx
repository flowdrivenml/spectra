"use client";
import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import {
  BaseEdge,
  Controls,
  Handle,
  Position,
  ReactFlow,
  ViewportPortal,
  type Edge,
  type EdgeProps,
  type Node,
  type NodeProps,
  type ReactFlowInstance,
} from "@xyflow/react";
import { basePath } from "@/lib/site.mjs";
import { closure } from "@/lib/graph";
import {
  arrange,
  rounded,
  wrap,
  type DiagramEdge,
  type DiagramNode,
  type Placed,
  type Route,
} from "./layout";

export type { DiagramEdge, DiagramNode };

type Tone = "selected" | "neighbour" | "other";
type Arch = Node<
  DiagramNode & { tone: Tone; off: boolean; pick: () => void },
  "arch"
>;
type Wire = Edge<
  Route & { lit: boolean; dashed: boolean; off: boolean; text?: string },
  "wire"
>;

function ArchNode({ data, width = 200, height = 96 }: NodeProps<Arch>) {
  const h = height;
  const lines = wrap(data.label);
  const top = data.tag ? 62 : 46;
  return (
    <button
      type="button"
      className="sd-node"
      data-tone={data.tone}
      data-off={data.off || undefined}
      aria-pressed={data.tone === "selected"}
      aria-label={data.tag ? `${data.tag}: ${data.label}` : data.label}
      onClick={data.pick}
    >
      <Handle type="target" position={Position.Top} />
      <svg width={width} height={h} viewBox={`0 0 ${width} ${h}`} aria-hidden>
        {data.mark ? (
          <path className="sd-outline" d="M20 4 L34 20 L20 36 L6 20 Z" />
        ) : (
          <>
            <path
              className="sd-outline"
              d={`M2 ${h - 2} V46 C2 24 62 18 100 2 C138 18 198 24 198 46 V${h - 2} Z`}
            />
            <path
              className="sd-inner"
              d={`M8 ${h - 8} V48 C8 31 64 25 100 11 C136 25 192 31 192 48 V${h - 8} Z`}
            />
            <path className="sd-gem" d="M100 17 l4 8 l-4 8 l-4 -8 Z" />
            {data.tag && (
              <text className="sd-tag" x="100" y="48">
                {data.tag}
              </text>
            )}
            <text
              className={data.label.length > 18 ? "sd-label long" : "sd-label"}
            >
              {lines.map((line, i) => (
                <tspan
                  key={i}
                  x="100"
                  y={top + i * 26 + (lines.length === 1 ? 14 : 0)}
                  dominantBaseline="hanging"
                >
                  {line}
                </tspan>
              ))}
            </text>
          </>
        )}
      </svg>
      <Handle type="source" position={Position.Bottom} />
    </button>
  );
}

function WireEdge({ id, data }: EdgeProps<Wire>) {
  if (!data) return null;
  const path = rounded(data.points);
  const end = data.points.at(-1)!;
  const before = data.points.at(-2)!;
  const angle =
    (Math.atan2(end.y - before.y, end.x - before.x) * 180) / Math.PI - 90;
  return (
    <g
      className="sd-wire"
      data-lit={data.lit || undefined}
      data-dashed={data.dashed || undefined}
      data-off={data.off || undefined}
    >
      {data.lit && <path className="sd-underlay" d={path} />}
      <BaseEdge id={id} path={path} />
      <path
        className="sd-head"
        d="M0 0 l-5 -10 l5 3 l5 -3 Z"
        transform={`translate(${end.x} ${end.y}) rotate(${angle})`}
      />
      {data.text && data.label && (
        <text
          className="sd-edge-label"
          x={data.label.x}
          y={data.label.y}
          dominantBaseline="middle"
        >
          {data.text}
        </text>
      )}
    </g>
  );
}

const nodeTypes = { arch: ArchNode };
const edgeTypes = { wire: WireEdge };
const REACH = 200;

function polar(cx: number, cy: number, r: number, deg: number) {
  const a = ((deg - 90) * Math.PI) / 180;
  const round = (n: number) => Math.round(n * 100) / 100;
  return `${round(cx + r * Math.cos(a))} ${round(cy + r * Math.sin(a))}`;
}

/** The rose window, the eye, its one beam and the page frame. */
function Overseer({
  cx,
  cy,
  bounds,
  target,
  look,
  closed,
}: {
  cx: number;
  cy: number;
  bounds: { x: number; y: number; width: number; height: number };
  target?: { x: number; y: number };
  look: { x: number; y: number };
  closed: boolean;
}) {
  const id = useId().replace(/\W/g, "");
  const { x, y, width, height } = bounds;
  const [x1, y1] = [x + width, y + height];
  const frame = (inset: number) => {
    const l = x + inset;
    const r = x1 - inset;
    const top = y + inset * 1.25;
    const span = r - l;
    return `M${l} ${y1 - inset} V${y + 374} C${l} ${y + 154} ${l + span * 0.27} ${y + 108} ${cx} ${top} C${r - span * 0.27} ${y + 108} ${r} ${y + 154} ${r} ${y + 374} V${y1 - inset} Z`;
  };
  const p = (r: number, deg: number) => polar(cx, cy, r, deg);
  const at = (dx: number, dy: number) => `${cx + dx} ${cy + dy}`;
  const lid = `M${at(-74, 0)} C${at(-48, -32)} ${at(-24, -44)} ${at(0, -46)} C${at(24, -44)} ${at(48, -32)} ${at(74, 0)} C${at(48, 32)} ${at(24, 44)} ${at(0, 46)} C${at(-24, 44)} ${at(-48, 32)} ${at(-74, 0)}`;
  const diamond = (dx: number, dy: number) =>
    `M${dx} ${dy - 9} l6 9 l-6 9 l-6 -9 Z`;
  return (
    <svg className="sd-overseer" aria-hidden data-closed={closed || undefined}>
      <defs>
        <radialGradient id={id + "g"}>
          <stop offset="0%" stopColor="#C5142A" stopOpacity=".34" />
          <stop offset="40%" stopColor="#7A0B1D" stopOpacity=".14" />
          <stop offset="70%" stopColor="#7A0B1D" stopOpacity="0" />
        </radialGradient>
        {target && (
          <linearGradient
            id={id + "b"}
            gradientUnits="userSpaceOnUse"
            x1="0"
            y1={cy + 40}
            x2="0"
            y2={target.y}
          >
            <stop offset="0" stopColor="#F0384A" stopOpacity="0" />
            <stop offset="1" stopColor="#F0384A" stopOpacity=".22" />
          </linearGradient>
        )}
      </defs>
      <circle
        className="sd-glow"
        cx={cx}
        cy={cy}
        r="300"
        fill={`url(#${id}g)`}
      />
      <path className="sd-frame" d={frame(0)} />
      <path className="sd-frame inner" d={frame(12)} />
      {[
        [cx, y],
        [x, y + 374],
        [x1, y + 374],
        [x, y1],
        [x1, y1],
      ].map(([dx, dy]) => (
        <path key={`${dx} ${dy}`} className="sd-ornament" d={diamond(dx, dy)} />
      ))}
      {target && !closed && (
        <path
          d={`M${cx} ${cy + 40} L${target.x - 96} ${target.y} L${target.x + 96} ${target.y} Z`}
          fill={`url(#${id}b)`}
        />
      )}
      <g className="sd-tracery">
        {[166, 158, 96, 88].map((r) => (
          <circle key={r} cx={cx} cy={cy} r={r} />
        ))}
        <g className="sd-petals" style={{ transformOrigin: `${cx}px ${cy}px` }}>
          {Array.from({ length: 16 }, (_, i) => {
            const a = i * 22.5;
            const [kx, ky] = p(142, a + 11.25).split(" ");
            return (
              <g key={i}>
                <path
                  d={`M${p(96, a - 9)} C${p(122, a - 12)} ${p(138, a - 7)} ${p(155, a)} C${p(138, a + 7)} ${p(122, a + 12)} ${p(96, a + 9)}`}
                />
                <circle cx={kx} cy={ky} r="8" />
                <path d={`M${p(96, a + 11.25)} L${p(132, a + 11.25)}`} />
              </g>
            );
          })}
        </g>
      </g>
      <circle cx={cx} cy={cy} r="86" fill="#0C0306" />
      <g className="sd-lashes">
        {Array.from({ length: 15 }, (_, i) => -70 + i * 10).map((a) => (
          <path key={a} d={`M${p(58, a)} L${p(a % 30 === 0 ? 72 : 66, a)}`} />
        ))}
      </g>
      <g className="sd-lid" style={{ transformOrigin: `${cx}px ${cy}px` }}>
        <path d={lid} fill="#EBD8CD" />
        <g
          className="sd-gaze"
          style={{ transform: `translate(${look.x}px, ${look.y}px)` }}
        >
          <circle
            cx={cx}
            cy={cy}
            r="27"
            fill="#9E0C1F"
            stroke="#23030A"
            strokeWidth="3"
          />
          {Array.from({ length: 30 }, (_, i) => (
            <path
              key={i}
              d={`M${p(11, i * 12)} L${p(25, i * 12)}`}
              stroke="#FF6B78"
              strokeWidth=".8"
            />
          ))}
          <ellipse
            className="sd-slit"
            style={{ transformOrigin: `${cx}px ${cy}px` }}
            cx={cx}
            cy={cy}
            rx="10"
            ry="23"
            fill="#040103"
          />
          <circle cx={cx - 9} cy={cy - 10} r="3.5" fill="#FFF6F2" />
        </g>
        <path d={lid} fill="none" stroke="#FF8E99" strokeWidth="1.5" />
      </g>
      <path
        className="sd-brow"
        d={`M${at(-84, 0)} C${at(-50, -52)} ${at(-22, -60)} ${at(0, -62)} C${at(22, -60)} ${at(50, -52)} ${at(84, 0)}`}
      />
    </svg>
  );
}

/** The most connected stage, preferring the middle of the drawing. */
function central(placed: Record<string, Placed>, edges: DiagramEdge[]) {
  const boxes = Object.values(placed);
  const middle =
    (Math.min(...boxes.map((b) => b.y)) + Math.max(...boxes.map((b) => b.y))) /
    2;
  const degree = (id: string) =>
    edges.filter(([a, b]) => a === id || b === id).length;
  return Object.keys(placed).sort(
    (a, b) =>
      degree(b) - degree(a) ||
      Math.abs(placed[a].y - middle) - Math.abs(placed[b].y - middle),
  )[0];
}

export function SpectraDiagram({
  title,
  caption,
  nodes,
  edges,
  inactive,
  selected,
  onSelect,
}: {
  title: string;
  caption?: string;
  nodes: Record<string, DiagramNode>;
  edges: DiagramEdge[];
  inactive?: Set<string>;
  /** Controlled selection, for diagrams that follow a simulation. */
  selected?: string;
  onSelect?: (id: string) => void;
}) {
  const layout = useMemo(() => arrange(nodes, edges), [nodes, edges]);
  const first = useMemo(
    () =>
      central(
        Object.fromEntries(
          Object.entries(layout.placed).filter(([id]) => !nodes[id].mark),
        ),
        edges,
      ),
    [layout, nodes, edges],
  );
  const [own, setOwn] = useState<string>();
  const [closed, setClosed] = useState(false);
  const [wide, setWide] = useState(680);
  const narrow = wide < 560;
  const [showCanvas, setShowCanvas] = useState<boolean>();
  const [pointer, setPointer] = useState<{ x: number; y: number }>();
  const [api, setApi] = useState<ReactFlowInstance<Arch, Wire>>();
  const id = useId().replace(/\W/g, "");
  const box = useRef<HTMLElement>(null);
  const canvasBox = useRef<HTMLDivElement>(null);
  const canvas = showCanvas ?? !narrow;
  const chosen = selected ?? own ?? first;
  const focus = closed || !(chosen in nodes) ? "" : chosen;

  const boxes = Object.values(layout.placed);
  const xs = layout.routes.flatMap((r) => r.points.map((p) => p.x));
  const left = Math.min(...boxes.map((b) => b.x), ...xs);
  const right = Math.max(...boxes.map((b) => b.x + b.w), ...xs);
  const top = Math.min(...boxes.map((b) => b.y));
  const bottom = Math.max(...boxes.map((b) => b.y + b.h));
  const cx = (left + right) / 2;
  const cy = top - 200;
  const half = Math.max((right - left) / 2 + 56, 260);
  const bounds = {
    x: cx - half,
    y: cy - REACH,
    width: half * 2,
    height: bottom + 56 - (cy - REACH),
  };
  const fit = () => void api?.fitBounds(bounds, { padding: 0.02 });

  useEffect(() => {
    const observer = new ResizeObserver(([entry]) =>
      setWide(entry.contentRect.width),
    );
    observer.observe(box.current!);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    if (!api || !canvasBox.current) return;
    const observer = new ResizeObserver(fit);
    observer.observe(canvasBox.current);
    return () => observer.disconnect();
    // Refit when the drawing changes size, not on every render.
  }, [api, bounds.width, bounds.height]); // eslint-disable-line react-hooks/exhaustive-deps

  const pick = (node: string) => {
    setClosed(false);
    setPointer(undefined);
    setOwn(node);
    onSelect?.(node);
  };
  const near = new Set(
    edges.flatMap(([a, b]) => (a === focus ? [b] : b === focus ? [a] : [])),
  );
  const flowNodes: Arch[] = Object.entries(layout.placed).map(([key, at]) => ({
    id: key,
    type: "arch",
    position: { x: at.x, y: at.y },
    width: at.w,
    height: at.h,
    data: {
      ...nodes[key],
      tone: key === focus ? "selected" : near.has(key) ? "neighbour" : "other",
      off: inactive?.has(key) ?? false,
      pick: () => pick(key),
    },
  }));
  const flowEdges: Wire[] = edges.map(([source, target, text, dashed], i) => ({
    id: `${source}-${target}-${i}`,
    type: "wire",
    source,
    target,
    data: {
      ...layout.routes[i],
      text,
      dashed: dashed ?? false,
      lit: !!focus && (source === focus || target === focus),
      off: !!(inactive?.has(source) || inactive?.has(target)),
    },
  }));

  const aim = focus
    ? {
        x: layout.placed[focus].x + layout.placed[focus].w / 2,
        y: layout.placed[focus].y + layout.placed[focus].h / 2,
      }
    : undefined;
  const clamp = (n: number, max: number) => Math.max(-max, Math.min(max, n));
  const toward = pointer ?? aim;
  const look = toward
    ? {
        x: clamp((toward.x - cx) / 14, 20),
        y: clamp((toward.y - cy) / 30, 9),
      }
    : { x: 0, y: 0 };

  const name = (node: string) => nodes[node].label;
  const list = (ids: string[]) => ids.map(name).join(", ") || "no other stage";
  const fed = edges.filter(([a, b]) => b === focus && a !== b).map((e) => e[0]);
  const feeds = edges
    .filter(([a, b]) => a === focus && a !== b)
    .map((e) => e[1]);
  const up = closure(edges as [string, string][], focus, true);
  const down = closure(edges as [string, string][], focus, false);
  const info = focus ? nodes[focus] : undefined;
  // Tall enough that a narrow, deep drawing keeps its labels readable.
  const scale = Math.min(1, wide / bounds.width);
  const height = Math.max(420, Math.min(bounds.height * scale, 1500));

  return (
    <figure
      className="sd not-prose"
      ref={box}
      aria-label={title}
      data-closed={closed || undefined}
    >
      <figcaption>
        <div className="sd-title">
          <strong>{title}</strong>
          {caption && <p>{caption}</p>}
        </div>
        <div className="sd-verdict" aria-live="polite">
          <strong data-long={(info?.label.length ?? 0) > 28 || undefined}>
            {info
              ? [info.tag, info.label].filter(Boolean).join(": ")
              : "It sleeps"}
          </strong>
          {info && (
            <>
              <span aria-hidden>✦</span>
              <p>
                Fed by {list([...new Set(fed)])}. Feeds{" "}
                {list([...new Set(feeds)])}.
              </p>
            </>
          )}
        </div>
      </figcaption>
      <div className="sd-tools">
        <label>
          Inspect
          <select value={focus} onChange={(e) => pick(e.target.value)}>
            <option value="">Nothing selected</option>
            {Object.entries(nodes)
              .filter(([, node]) => !node.mark)
              .map(([key, node]) => (
                <option key={key} value={key}>
                  {node.label}
                </option>
              ))}
          </select>
        </label>
        <button
          type="button"
          onClick={() => {
            setShowCanvas(!canvas);
            setApi(undefined);
          }}
        >
          {canvas ? "List view" : "Graph view"}
        </button>
        <button
          type="button"
          onClick={() => {
            setClosed(false);
            setPointer(undefined);
            setOwn(undefined);
            fit();
          }}
        >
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
      </div>
      {canvas ? (
        <div
          className="sd-canvas"
          ref={canvasBox}
          style={{ height } as CSSProperties}
          onPointerMove={(e) => {
            if (!api || matchMedia("(prefers-reduced-motion: reduce)").matches)
              return;
            setPointer(
              api.screenToFlowPosition({ x: e.clientX, y: e.clientY }),
            );
          }}
        >
          <ReactFlow
            id={id}
            nodes={flowNodes}
            edges={flowEdges}
            nodeTypes={nodeTypes}
            edgeTypes={edgeTypes}
            onInit={(instance) => {
              setApi(instance);
              void instance.fitBounds(bounds, { padding: 0.02 });
            }}
            minZoom={0.1}
            maxZoom={2.5}
            nodesDraggable={false}
            nodesFocusable={false}
            edgesFocusable={false}
            nodesConnectable={false}
            elementsSelectable={false}
            deleteKeyCode={null}
            zoomOnScroll={false}
            preventScrolling={false}
          >
            <ViewportPortal>
              <Overseer
                cx={cx}
                cy={cy}
                bounds={bounds}
                target={aim}
                look={look}
                closed={closed}
              />
            </ViewportPortal>
            <Controls showInteractive={false} onFitView={fit} />
          </ReactFlow>
        </div>
      ) : (
        <div className="node-list">
          {Object.entries(nodes)
            .filter(([, node]) => !node.mark)
            .map(([key, node]) => (
              <button
                type="button"
                key={key}
                className={inactive?.has(key) ? "inactive" : ""}
                aria-pressed={focus === key}
                onClick={() => pick(key)}
              >
                {[node.tag, node.label].filter(Boolean).join(": ")}
              </button>
            ))}
        </div>
      )}
      <div className="sd-foot">
        <button type="button" onClick={() => setClosed(!closed)}>
          {closed ? "Wake the eye" : "Close the eye"}
        </button>
      </div>
      {info?.summary && (
        <div className="node-info">
          <strong>{info.label}</strong>
          <p>{info.summary}</p>
          <dl>
            {info.inputs && (
              <>
                <dt>Inputs</dt>
                <dd>{info.inputs}</dd>
              </>
            )}
            {info.outputs && (
              <>
                <dt>Outputs</dt>
                <dd>{info.outputs}</dd>
              </>
            )}
            {info.history && (
              <>
                <dt>History</dt>
                <dd>{info.history}</dd>
              </>
            )}
            <dt>Depends on</dt>
            <dd>
              {[...up]
                .filter((n) => n !== focus)
                .map(name)
                .join(", ") || "none"}
            </dd>
            <dt>Feeds</dt>
            <dd>
              {[...down]
                .filter((n) => n !== focus)
                .map(name)
                .join(", ") || "none"}
            </dd>
          </dl>
          {info.href && (
            <p>
              <a href={basePath + info.href}>Read more →</a>
            </p>
          )}
        </div>
      )}
      <details>
        <summary>Read connections as text</summary>
        <ul>
          {edges.map(([from, to, label], i) => (
            <li key={i}>
              {[name(from), label, name(to)].filter(Boolean).join(" → ")}
            </li>
          ))}
        </ul>
      </details>
    </figure>
  );
}
