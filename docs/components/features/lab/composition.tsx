"use client";
import { useId, useMemo, useState } from "react";
import { scenarios, stream, type ScenarioId } from "@/data/market";
import {
  allowedNormalizations,
  boundaries,
  buildGraph,
  evaluate,
  invalidation,
  measures,
  normalizations,
  temporals,
  thresholds,
  type Branch,
  type Config,
  type Graph,
} from "@/lib/features/lab";
import type { MarketEvent } from "@/lib/sampling/types";
import { Choice, Lines, Slider, format } from "./shared";

const initial: Config = {
  a: {
    measure: "signed",
    temporal: "eventEwma",
    length: 8,
    normalization: "share",
    window: 20,
  },
  b: {
    measure: "signed",
    temporal: "cumsum",
    length: 8,
    normalization: "none",
    window: 20,
  },
  rule: "tick",
  threshold: thresholds.tick.value,
};

const entries = <T extends string>(o: Record<T, string>) =>
  Object.entries(o) as [T, string][];

function BranchControls({
  name,
  branch,
  onChange,
}: {
  name: string;
  branch: Branch;
  onChange: (next: Branch) => void;
}) {
  const set = (next: Partial<Branch>) => onChange({ ...branch, ...next });
  const allowed = allowedNormalizations(branch.measure);
  const normalization = allowed.includes(branch.normalization)
    ? branch.normalization
    : "none";
  return (
    <fieldset className="flab-branch">
      <legend>Branch {name}</legend>
      <div className="lab-controls">
        <Choice
          label="Input"
          value={branch.measure}
          options={entries(measures)}
          onChange={(measure) => set({ measure })}
        />
        <Choice
          label="Temporal operator"
          value={branch.temporal}
          options={entries(temporals)}
          onChange={(temporal) =>
            set({ temporal, length: temporal === "timeEwma" ? 2000 : 8 })
          }
        />
        {branch.temporal !== "none" && branch.temporal !== "cumsum" && (
          <Slider
            label={
              branch.temporal === "rollingSum"
                ? "Window W (observations)"
                : branch.temporal === "timeEwma"
                  ? "Half-life h (ms)"
                  : "Half-life h (observations)"
            }
            value={branch.length}
            min={branch.temporal === "timeEwma" ? 100 : 1}
            max={branch.temporal === "timeEwma" ? 10000 : 64}
            step={branch.temporal === "timeEwma" ? 100 : 1}
            onChange={(length) => set({ length })}
          />
        )}
        <Choice
          label="Normalization"
          value={normalization}
          options={allowed.map((k) => [k, normalizations[k]])}
          onChange={(normalization) => set({ normalization })}
        />
        {normalization === "zscore" && (
          <Slider
            label="z-score window"
            value={branch.window}
            min={2}
            max={100}
            onChange={(window) => set({ window })}
          />
        )}
      </div>
    </fieldset>
  );
}

function GraphView({
  graph,
  changed,
  active,
}: {
  graph: Graph;
  changed: Set<string>;
  active: Set<string>;
}) {
  const arrow = useId();
  const depth = new Map<string, number>();
  const rows: number[] = [];
  const place = new Map<string, [number, number]>();
  for (const node of graph.nodes) {
    const d = node.inputs.length
      ? 1 + Math.max(...node.inputs.map((i) => depth.get(i)!))
      : 0;
    depth.set(node.key, d);
    const row = rows[d] ?? 0;
    rows[d] = row + 1;
    place.set(node.key, [d * 165 + 4, row * 54 + 4]);
  }
  const width = rows.length * 165;
  const height = Math.max(...rows) * 54;
  const name = (key: string) => graph.nodes.findIndex((n) => n.key === key) + 1;
  return (
    <div className="flab-scroll" tabIndex={0}>
      <svg
        className="flab-graph"
        viewBox={`0 0 ${width} ${height}`}
        style={{ width, minWidth: width }}
        role="img"
        aria-label="Computational graph; the node table below lists the same nodes and inputs"
      >
        <defs>
          <marker
            id={arrow}
            viewBox="0 0 8 8"
            refX="8"
            refY="4"
            markerWidth="6"
            markerHeight="6"
            orient="auto"
          >
            <path d="M0 0L8 4L0 8z" />
          </marker>
        </defs>
        {graph.nodes.flatMap((node) =>
          node.inputs.map((input) => {
            const [x1, y1] = place.get(input)!;
            const [x2, y2] = place.get(node.key)!;
            return (
              <line
                key={input + node.key}
                className="edge"
                x1={x1 + 150}
                y1={y1 + 21}
                x2={x2}
                y2={y2 + 21}
                markerEnd={`url(#${arrow})`}
              />
            );
          }),
        )}
        {graph.nodes.map((node) => {
          const [x, y] = place.get(node.key)!;
          return (
            <g
              key={node.key}
              data-use={graph.usedBy[node.key]}
              data-changed={changed.has(node.key) || undefined}
              data-active={active.has(node.key) || undefined}
            >
              <rect x={x} y={y} width={150} height={42} rx={4} />
              <text x={x + 6} y={y + 17}>
                {name(node.key)}. {node.label.slice(0, 21)}
              </text>
              <text x={x + 6} y={y + 33}>
                {graph.usedBy[node.key] === "shared"
                  ? "shared"
                  : "branch " + graph.usedBy[node.key]}
                {changed.has(node.key) ? " · rebuilt" : ""}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

function describe(e: MarketEvent) {
  if (e.kind === "trade")
    return `t = ${e.t} ms · venue ${e.venue ?? "A"} trade: ${e.side === 1 ? "buy" : e.side === -1 ? "sell" : "unknown side"} ${e.qty} at tick ${e.price}`;
  if (e.kind === "book")
    return `t = ${e.t} ms · venue ${e.venue ?? "A"} book: best bid ${e.bids[0]?.[1]}@${e.bids[0]?.[0]}, best ask ${e.asks[0]?.[1]}@${e.asks[0]?.[0]}`;
  return `t = ${e.t} ms · ${e.kind === "gap" ? "feed gap: all node state is cleared" : "timer tick"}`;
}

export default function CompositionLab() {
  const [scenario, setScenario] = useState<ScenarioId>("mixed");
  const [[config, previous], setConfigs] = useState<[Config, Config]>([
    initial,
    initial,
  ]);
  const [at, setAt] = useState(60);
  const set = (next: Partial<Config>) =>
    setConfigs(([current]) => [{ ...current, ...next }, current]);

  const events = useMemo(() => stream(scenario), [scenario]);
  const graph = useMemo(() => buildGraph(config), [config]);
  const rows = useMemo(() => evaluate(graph, events), [graph, events]);
  const change = invalidation(buildGraph(previous), graph);
  const changed = new Set(change.recomputed);
  const last = events.length - 1;
  const cursor = Math.min(at, last);
  const row = rows[cursor];
  const before = rows[cursor - 1];
  const name = (key: string) => graph.nodes.findIndex((n) => n.key === key) + 1;
  const series = (key: string) => rows.map((r) => r.value[key]);
  const shared = graph.nodes.filter(
    (n) => graph.usedBy[n.key] === "shared",
  ).length;

  return (
    <figure className="lab feat flab not-prose" aria-label="Composition lab">
      <figcaption>
        <strong>Feature composition</strong>
        <span className="illustrative">Illustrative synthetic data</span>
      </figcaption>
      <div className="lab-controls">
        <Choice
          label="Input stream"
          value={scenario}
          options={entries(scenarios)}
          onChange={setScenario}
        />
        <Choice
          label="Sampling boundaries"
          value={config.rule}
          options={entries(boundaries)}
          onChange={(rule) =>
            set({
              rule,
              threshold: rule === "none" ? 0 : thresholds[rule].value,
            })
          }
        />
        {config.rule !== "none" && (
          <Slider
            label={thresholds[config.rule].label}
            value={config.threshold}
            min={thresholds[config.rule].value / 10}
            max={thresholds[config.rule].value * 5}
            step={thresholds[config.rule].value / 10}
            onChange={(threshold) => set({ threshold })}
          />
        )}
      </div>
      <BranchControls name="A" branch={config.a} onChange={(a) => set({ a })} />
      <BranchControls name="B" branch={config.b} onChange={(b) => set({ b })} />
      <p className="feat-note" role="status" data-testid="reuse">
        {graph.nodes.length} nodes, {shared} shared by both branches. Last
        change: {change.reused.length} reused, {change.recomputed.length}{" "}
        rebuilt.
      </p>
      <GraphView graph={graph} changed={changed} active={row.updated} />
      <div className="lab-playback" role="group" aria-label="Playback">
        <button type="button" onClick={() => setAt(Math.max(0, cursor - 1))}>
          Step back
        </button>
        <button type="button" onClick={() => setAt(Math.min(last, cursor + 1))}>
          Step forward
        </button>
        <label className="lab-scrub">
          Event {cursor + 1} of {events.length}
          <input
            type="range"
            min={0}
            max={last}
            value={cursor}
            onChange={(e) => setAt(Number(e.target.value))}
          />
        </label>
      </div>
      <p className="feat-event">{describe(events[cursor])}</p>
      <Lines
        label="Branch A output after each event"
        cursor={cursor}
        series={[{ name: "A", values: series(graph.a), tone: "statistic" }]}
      />
      <Lines
        label="Branch B output after each event"
        cursor={cursor}
        series={[{ name: "B", values: series(graph.b), tone: "venue-b" }]}
      />
      <div className="table-scroll" tabIndex={0}>
        <table>
          <thead>
            <tr>
              <th>Node</th>
              <th>Inputs</th>
              <th>Before</th>
              <th>After</th>
              <th>This event</th>
              <th>Last change</th>
            </tr>
          </thead>
          <tbody>
            {graph.nodes.map((node) => (
              <tr key={node.key}>
                <td>
                  {name(node.key)}. {node.label}
                </td>
                <td>{node.inputs.map(name).join(", ") || "source"}</td>
                <td>{format(before?.value[node.key])}</td>
                <td>{format(row.value[node.key])}</td>
                <td>{row.updated.has(node.key) ? "updated" : "held"}</td>
                <td>{changed.has(node.key) ? "rebuilt" : "reused"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </figure>
  );
}
