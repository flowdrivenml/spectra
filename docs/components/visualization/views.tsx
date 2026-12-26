"use client";
// The views proposed in the specification. Every number shown comes from
// lib/visualization-measures applied to a replay cut at the cursor.
import { useMemo, useState } from "react";
import { LOW, STEPS, type Frame } from "@/lib/visualization";
import * as m from "@/lib/visualization-measures";
import { Field, fmt, Plot, type Bar, type Cell, type Line } from "./primitives";
import {
  Controls,
  priceOf,
  priceRange,
  Select,
  Snapshot,
  useChoice,
  type Options,
  type ViewProps,
} from "./shared";

/** Bin prices into rows and steps into columns for a field view. */
function cells(
  frames: Frame[],
  o: Options,
  column: (t: number) => (number | null)[],
) {
  const [from, count] = priceRange(frames, o.resolution);
  const grid = frames.map((_, t) =>
    m.bucket(column(t).slice(from, from + count), o.resolution),
  );
  return { from, grid: m.bin(grid, o.binning) };
}
const at = (column: number, o: Options) => column * o.binning;
const time = (o: Options) => (c: number) => `${at(c, o)}s`;
const prices = (from: number, o: Options) => (r: number) =>
  String(LOW + from + r * o.resolution);
const list = <T extends string>(o: Record<T, string>) =>
  Object.entries(o) as [T, string][];

export function Memory({ frames, o }: ViewProps) {
  const options = list(m.memoryMeasures);
  const [bright, brightness] = useChoice<m.MemoryMeasure>(
    "Brightness",
    "current",
    options,
  );
  const [fade, opacity] = useChoice<m.MemoryMeasure | "none">(
    "Opacity",
    "none",
    [["none", "Uniform"], ...options],
  );
  const [rough, texture] = useChoice<m.MemoryMeasure | "none">(
    "Texture",
    "none",
    [["none", "None"], ...options],
  );
  const [hue, colouring] = useChoice("Colour", "magnitude", [
    ["magnitude", "By magnitude"],
    ["side", "Share of time as bid or offer"],
  ]);
  const state = useMemo(
    () => m.memory(frames, o.halfLife),
    [frames, o.halfLife],
  );
  const pick = (key: m.MemoryMeasure) =>
    cells(frames, o, (t) => state[t].map((l) => l[key]));
  const { from, grid } = pick(bright);
  const unit = (key: m.MemoryMeasure | "none") => {
    if (key === "none") return undefined;
    const g = pick(key).grid;
    const top = Math.max(1e-9, ...g.flat().map((v) => v ?? 0));
    return g.map((c) => c.map((v) => (v === null ? null : v / top)));
  };
  const sides = cells(frames, o, (t) =>
    state[t].map((l) => (l.bidShare === null ? 0 : 2 * l.bidShare - 1)),
  ).grid;
  return (
    <>
      <Controls>
        {brightness}
        {opacity}
        {texture}
        {colouring}
      </Controls>
      <Field
        label="Historical liquidity memory field, price against time"
        grid={
          hue === "side"
            ? grid.map((c, i) =>
                c.map((v, r) =>
                  v === null ? null : Math.sign(sides[i][r] ?? 0) * v,
                ),
              )
            : grid
        }
        kind={hue === "side" ? "diverging" : "sequential"}
        scale={o.scale}
        amplitude={o.amplitude}
        alpha={unit(fade)}
        texture={unit(rough)}
        columnLabel={time(o)}
        rowLabel={prices(from, o)}
        describe={({ column, row }, v) =>
          `Second ${at(column, o)}, price ${priceOf(from, row, o.resolution)}: ${
            v === null
              ? "outside observed coverage"
              : `${m.memoryMeasures[bright]} ${fmt(Math.abs(v))}`
          }`
        }
      />
    </>
  );
}

const endings = {
  open: "still present",
  depleted: "observed to empty",
  "censored-coverage": "left coverage (censored)",
  "censored-gap": "feed interrupted (censored)",
};
export function Lifetimes({ episodes, o }: ViewProps) {
  const [least, filter] = useChoice("Show spells of at least", 1, [
    [1, "1 s"],
    [5, "5 s"],
    [20, "20 s"],
  ]);
  const shown = episodes.filter((e) => m.lifetime(e) >= least);
  const bars: Bar[] = shown.map((e) => ({
    x0: e.birth,
    x1: e.last + 1,
    y0: e.price - 0.4,
    y1: e.price + 0.4,
    tone: e.side === "bid" ? "buy" : "sell",
    hollow: e.end.startsWith("censored") || e.unknownStart,
    opacity: Math.min(1, 0.25 + e.max / 40),
    text: `${e.side} at ${e.price}: ${e.unknownStart ? "present when first seen, " : "born "}second ${e.birth}, ${m.lifetime(e)} s, peak ${e.max}, ${e.integral} quantity-seconds, ${e.updates} updates, ${e.executed} executed, ${e.replenished} replenished, ${endings[e.end]}`,
  }));
  const curve = m.survival(m.spells(episodes));
  const points: [number, number][] = [[0, 1]];
  let last = 1;
  for (const s of curve) {
    points.push([s.t, last], [s.t, s.survival]);
    last = s.survival;
  }
  return (
    <>
      <Controls>{filter}</Controls>
      <Plot
        label="Price-level occupancy spells"
        x="second"
        y="price"
        bars={bars}
        xDomain={[0, STEPS]}
        height={320}
      />
      <p className="viz-note">
        Outlined ribbons have an unknown start or a censored end; filled ribbons
        were seen to start. Opacity follows the largest size. These are level
        spells, not order lifetimes. {shown.length} of {episodes.length} shown
        at price step{" "}
        {o.resolution === 1 ? "one tick" : "one tick (not binned)"}.
      </p>
      <Plot
        label="Survival of level spells, Kaplan-Meier estimate"
        x="lifetime (s)"
        y="share still present"
        lines={[{ name: "Kaplan-Meier estimate", tone: "gold", points }]}
        xDomain={[0, Math.max(10, curve.at(-1)?.t ?? 0)]}
        yDomain={[0, 1]}
        height={160}
      />
      {!curve.length && (
        <p className="viz-note">
          No spell has been seen to end, so the estimate stays at one.
        </p>
      )}
    </>
  );
}

export function Flow({ frames, t, o }: ViewProps) {
  const [lag, choose] = useChoice("Compare with", 10, [
    [1, "1 s earlier"],
    [5, "5 s earlier"],
    [10, "10 s earlier"],
    [30, "30 s earlier"],
  ]);
  const [which, sideChoice] = useChoice<"bid" | "ask">("Side", "ask", [
    ["ask", "Offers"],
    ["bid", "Bids"],
  ]);
  const before = frames[t - lag];
  const now = frames[t];
  const depth = (f: Frame) =>
    f.depth.map((v, i) => (f.side[i] === which ? (v ?? 0) : 0));
  // Only prices observed both times can be compared.
  const both = before?.depth.map((v, i) => v !== null && now.depth[i] !== null);
  const a = before ? depth(before).map((v, i) => (both![i] ? v : 0)) : [];
  const b = before ? depth(now).map((v, i) => (both![i] ? v : 0)) : [];
  const flow = before && before.valid && now.valid ? m.transport(a, b) : null;
  const [from, count] = priceRange(frames);
  return (
    <>
      <Controls>
        {choose}
        {sideChoice}
      </Controls>
      {!flow ? (
        <p className="viz-note">
          {t < lag
            ? "Not enough history yet."
            : "One of the two snapshots is unknown, so no flow is computed."}
        </p>
      ) : (
        <Plot
          label="Transport correspondence between two depth distributions"
          x="time: earlier (left) to now (right)"
          y="price"
          xDomain={[-0.35, 1.35]}
          yDomain={[LOW + from - 1, LOW + from + count]}
          height={320}
          points={[a, b].flatMap((column, side) =>
            column.flatMap((v, i) =>
              v
                ? [
                    {
                      x: side,
                      y: LOW + i,
                      size: 2 + Math.sqrt(v),
                      tone:
                        which === "bid" ? ("buy" as const) : ("sell" as const),
                      text: `${side ? "Now" : `${lag} s earlier`}: ${v} at ${LOW + i}`,
                    },
                  ]
                : [],
            ),
          )}
        >
          {(sx, sy) =>
            flow.moves.map((move, i) => (
              <path
                key={i}
                className="viz-line viz-gold"
                strokeDasharray="5 4"
                strokeWidth={Math.max(0.7, Math.sqrt(move.mass))}
                d={`M${sx(0.08)} ${sy(LOW + move.from)} C${sx(0.5)} ${sy(LOW + move.from)} ${sx(0.5)} ${sy(LOW + move.to)} ${sx(0.92)} ${sy(LOW + move.to)}`}
              >
                <title>{`${fmt(move.mass)} units matched from ${LOW + move.from} to ${LOW + move.to} (inferred)`}</title>
              </path>
            ))
          }
        </Plot>
      )}
      {flow && (
        <p className="viz-note">
          Dashed curves are an inferred correspondence, never observed order
          movement. Matched across prices:{" "}
          {fmt(m.sum(flow.moves.map((v) => v.mass)))} units, work{" "}
          {fmt(flow.work)} unit-ticks. Appeared {fmt(flow.appeared)},
          disappeared {fmt(flow.disappeared)}.
          {o.resolution > 1 && " Price binning is not applied to this view."}
        </p>
      )}
    </>
  );
}

export function Pressure({ frames, t, o }: ViewProps) {
  const [what, choose] = useChoice("Field", "delta", [
    ["delta", "Difference B − S"],
    ["total", "Total B + S"],
    ["asymmetry", "Local asymmetry (B − S)/(B + S)"],
    ["buy", "Buying only"],
    ["sell", "Selling only"],
  ]);
  const [weight, distance] = useChoice("Distance weighting", 0, [
    [0, "None"],
    [10, "exp(−d/10 ticks)"],
    [3, "exp(−d/3 ticks)"],
  ]);
  const state = useMemo(
    () => m.pressure(frames, o.halfLife),
    [frames, o.halfLife],
  );
  const weighted = (v: number, i: number, k: number) => {
    const mid = frames[k].mid;
    return weight && mid !== null
      ? v * Math.exp(-Math.abs(LOW + i - mid) / weight)
      : v;
  };
  const side = (key: "buy" | "sell") =>
    cells(frames, o, (k) => state[k][key].map((v, i) => weighted(v, i, k)));
  const { from, grid: buy } = side("buy");
  const sell = side("sell").grid;
  const grid = buy.map((c, i) =>
    c.map((b, r) => {
      const s = sell[i][r];
      if (b === null || s === null) return null;
      if (what === "buy") return b;
      if (what === "sell") return s;
      if (what === "total") return b + s;
      if (what === "delta") return b - s;
      return b + s > 0.05 ? (b - s) / (b + s) : 0;
    }),
  );
  const last = buy.length - 1;
  const profile = (column: (number | null)[], sign: number): Bar[] =>
    column.flatMap((v, r) =>
      v && v > 0.05
        ? [
            {
              x0: 0,
              x1: sign * v,
              y0: LOW + from + r * o.resolution - 0.4,
              y1: LOW + from + (r + 1) * o.resolution - 0.6,
              tone: sign > 0 ? "buy" : "sell",
              text: `${sign > 0 ? "B" : "S"} = ${fmt(v)} at ${priceOf(from, r, o.resolution)}`,
            },
          ]
        : [],
    );
  return (
    <>
      <Controls>
        {choose}
        {distance}
      </Controls>
      <Field
        label="Execution pressure field, price against time. Blue is net buying, orange net selling"
        grid={grid}
        kind={
          what === "delta" || what === "asymmetry" ? "diverging" : "sequential"
        }
        scale={o.scale}
        amplitude={o.amplitude}
        columnLabel={time(o)}
        rowLabel={prices(from, o)}
        describe={({ column, row }) =>
          `Second ${at(column, o)}, price ${priceOf(from, row, o.resolution)}: B ${fmt(buy[column][row])}, S ${fmt(sell[column][row])}, half-life ${o.halfLife} s`
        }
      />
      {last >= 0 && (
        <Plot
          label={`Mirrored pressure profile at second ${t}`}
          x="decayed quantity: selling left, buying right"
          y="price"
          bars={[...profile(buy[last], 1), ...profile(sell[last], -1)]}
          height={220}
        />
      )}
    </>
  );
}

export function Absorption({ frames }: ViewProps) {
  const [horizon, choose] = useChoice("Response horizon", 5, [
    [2, "2 s"],
    [5, "5 s"],
    [15, "15 s"],
  ]);
  const all = m.responses(frames, horizon);
  const ready = all.filter((r) => r.status === "ready");
  const pending = all.filter((r) => r.status === "pending");
  const invalid = all.length - ready.length - pending.length;
  const quantity: Bar[] = all.map((r) => ({
    x0: r.step,
    x1: r.step + 0.8,
    y0: 0,
    y1: r.side === "buy" ? r.quantity : -r.quantity,
    tone: r.side === "buy" ? "buy" : "sell",
    hollow: r.status !== "ready",
    text: `Second ${r.step}: ${r.side} ${r.quantity}, ${
      r.status === "ready"
        ? `moved ${fmt(r.displacement)} ticks, consumed ${r.consumed}, replenished ${r.replenished}, withdrawn ${r.withdrawn}`
        : r.status === "pending"
          ? `response not yet observable until second ${r.step + horizon}`
          : "window crosses a feed interruption"
    }`,
  }));
  return (
    <>
      <Controls>{choose}</Controls>
      <Plot
        label="Aggressive quantity per second"
        x="second"
        y="net quantity: buys up, sells down"
        bars={quantity}
        xDomain={[0, STEPS]}
        height={170}
      />
      <Plot
        label="Quantity against subsequent price response"
        x="net aggressive quantity"
        y={`ticks moved in its direction over ${horizon} s`}
        points={ready.map((r) => ({
          x: r.quantity,
          y: r.displacement!,
          tone: r.side === "buy" ? "buy" : "sell",
          shape: r.side === "buy" ? "up" : "down",
          size: 4 + Math.min(4, r.replenished / 12),
          text: `Second ${r.step}: ${r.side} ${r.quantity}, moved ${fmt(r.displacement)}, score ${fmt(r.score, 2)} (estimated), replenished ${r.replenished}, withdrawn ${r.withdrawn}`,
        }))}
      />
      <Plot
        label="Estimated absorption score"
        x="second"
        y="score Q/(Q + κ·movement)"
        xDomain={[0, STEPS]}
        yDomain={[0, 1]}
        points={ready.map((r) => ({
          x: r.step,
          y: r.score!,
          tone: "absorption",
          text: `Second ${r.step}: estimated score ${fmt(r.score, 2)}`,
        }))}
        height={140}
      />
      <p className="viz-note">
        {ready.length} responses observed, {pending.length} pending (outlined
        bars), {invalid} invalid. A pending response is not drawn as zero.
      </p>
    </>
  );
}

export function PhaseSpace({ frames, t }: ViewProps) {
  const [window, choose] = useChoice("Trailing window", 10, [
    [5, "5 s"],
    [10, "10 s"],
    [20, "20 s"],
  ]);
  const [picked, setPicked] = useState<number | null>(null);
  const rows = frames.flatMap((f, i) => {
    const part = frames.slice(i - window + 1, i + 1);
    const start = frames[i - window]?.mid;
    if (i < window || part.some((p) => !p.valid) || start == null) return [];
    const buy = m.sum(part.map((p) => m.sum(p.buy)));
    const sell = m.sum(part.map((p) => m.sum(p.sell)));
    return [
      {
        step: i,
        x: buy + sell ? (buy - sell) / (buy + sell) : 0,
        y: f.mid! - start,
        spread: f.bestAsk! - f.bestBid!,
      },
    ];
  });
  const selected = Math.min(picked ?? t, t);
  return (
    <>
      <Controls>{choose}</Controls>
      <div className="viz-pair">
        <Plot
          label="Price chart"
          x="second"
          y="mid price"
          lines={[
            {
              name: "Mid",
              tone: "gold",
              points: frames.map((f) =>
                f.mid === null ? null : [f.step, f.mid],
              ),
            },
          ]}
          xDomain={[0, STEPS]}
        >
          {(sx, sy) =>
            frames[selected]?.mid != null && (
              <circle
                className="viz-cursor"
                cx={sx(selected)}
                cy={sy(frames[selected].mid!)}
                r={6}
              />
            )
          }
        </Plot>
        <Plot
          label="Pressure and response phase space"
          x="signed pressure, −1 selling to 1 buying"
          y={`price change over ${window} s (ticks)`}
          xDomain={[-1.1, 1.1]}
          lines={[
            {
              name: "Trajectory",
              tone: "quiet",
              points: rows.map((r, i) =>
                i && rows[i - 1].step !== r.step - 1 ? null : [r.x, r.y],
              ),
            },
          ]}
          points={rows.map((r) => ({
            x: r.x,
            y: r.y,
            size: r.step === selected ? 7 : 2 + Math.min(3, r.spread),
            shape: r.step === selected ? "ring" : "dot",
            tone: r.step === t ? "ink" : "gold",
            text: `Second ${r.step}: pressure ${fmt(r.x, 2)}, response ${fmt(r.y)} ticks, spread ${r.spread}`,
          }))}
          onPick={(i) => setPicked(rows[i]?.step ?? null)}
          height={260}
        />
      </div>
      <Snapshot frames={frames} step={selected} title="Selected observation" />
    </>
  );
}

export function Clocks({ frames }: ViewProps) {
  const names = list(m.clockNames);
  const [axis, choose] = useChoice<m.Clock>("Horizontal axis", "time", names);
  const c = useMemo(() => m.clocks(frames), [frames]);
  const keys = names.map(([k]) => k);
  const x = c.total[axis];
  const depth = frames.map((f) =>
    f.valid ? m.sum(f.depth.map((v) => v ?? 0)) : null,
  );
  const series = (get: (i: number) => number | null | undefined) =>
    frames.map((_, i): [number, number] | null => {
      const v = get(i);
      return v === null || v === undefined ? null : [x[i], v];
    });
  const speed = (key: m.Clock) =>
    m.relativeVelocity(c.increments.map((v) => v[key]));
  const tones = ["ink", "buy", "absorption"] as const;
  return (
    <>
      <Controls>{choose}</Controls>
      <Plot
        label="Tick positions of each clock"
        x={m.clockNames[axis]}
        y="clock (one row each)"
        yDomain={[-0.7, keys.length - 0.3]}
        rows={[...names].reverse().map(([, name]) => name.split(" (")[0])}
        height={240}
        points={keys.flatMap((key, row) =>
          m.ticks(c.total[key], m.clockThresholds[key]).map((i) => ({
            x: x[i],
            y: keys.length - 1 - row,
            size: 3,
            text: `${m.clockNames[key]} ticks at second ${i} (every ${m.clockThresholds[key]})`,
          })),
        )}
      />
      <Plot
        label="Relative clock velocity"
        x={m.clockNames[axis]}
        y="rate over last 10 s ÷ preceding 40 s"
        lines={(["updates", "volume", "time"] as const).map((key, i): Line => {
          const v = speed(key);
          return {
            name: m.clockNames[key],
            tone: tones[2 - i],
            dashed: key === "time",
            points: series((k) => v[k]),
          };
        })}
        height={170}
      />
      <div className="viz-pair">
        <Plot
          label="Visible depth"
          x={m.clockNames[axis]}
          y="observed depth"
          lines={[
            { name: "Depth", tone: "gold", points: series((i) => depth[i]) },
          ]}
          height={150}
        />
        <Plot
          label="Mid price"
          x={m.clockNames[axis]}
          y="mid"
          lines={[
            { name: "Mid", tone: "ink", points: series((i) => frames[i].mid) },
          ]}
          height={150}
        />
      </div>
    </>
  );
}

export function Trajectories({ frames, t }: ViewProps) {
  const [method, choose] = useChoice("Projection", "causal", [
    ["causal", "PCA fitted on warm-up, then frozen"],
    ["offline", "PCA fitted on everything shown (offline, uses the future)"],
    ["direct", "Direct: imbalance against depth"],
  ]);
  const [picked, setPicked] = useState<number | null>(null);
  const x = m.stateVectors(frames, method === "offline" ? "all" : "warmup");
  const fit = (method === "offline" ? x : x.slice(0, m.WARMUP)).filter(
    (v): v is number[] => v !== null,
  );
  const axes =
    fit.length > 3 && method !== "direct" ? m.principalAxes(fit) : null;
  const rows = x.flatMap((v, step) => {
    if (!v || (method !== "direct" && !axes)) return [];
    const [a, b] =
      method === "direct"
        ? [
            v[m.stateFeatures.indexOf("imbalance")],
            v[m.stateFeatures.indexOf("depth")],
          ]
        : axes!.project(v);
    return [{ step, a, b }];
  });
  const selected = Math.min(picked ?? t, t);
  return (
    <>
      <Controls>{choose}</Controls>
      {!rows.length && (
        <p className="viz-note">
          The scales are fitted on the first {m.WARMUP} s. Move the cursor past
          them.
        </p>
      )}
      <Plot
        label="Market state trajectory"
        x={method === "direct" ? "imbalance (standardized)" : "component 1"}
        y={method === "direct" ? "depth (standardized)" : "component 2"}
        lines={[
          {
            name: "Trajectory",
            tone: "quiet",
            points: rows.map((r, i) =>
              i && rows[i - 1].step !== r.step - 1 ? null : [r.a, r.b],
            ),
          },
        ]}
        points={rows.map((r) => ({
          x: r.a,
          y: r.b,
          shape: r.step === selected ? "ring" : "dot",
          size: r.step === selected ? 7 : 2 + (3 * r.step) / STEPS,
          tone: r.step === t ? "ink" : "gold",
          text: `Second ${r.step}: (${fmt(r.a, 3)}, ${fmt(r.b, 3)})`,
        }))}
        onPick={(i) => setPicked(rows[i]?.step ?? null)}
        height={320}
      />
      {axes && (
        <p className="viz-note">
          The two axes carry {fmt(100 * axes.explained[0], 3)}% and{" "}
          {fmt(100 * axes.explained[1], 3)}% of the variance of the fitting
          sample; the rest is not visible here. Point size grows with time.
        </p>
      )}
      <Snapshot frames={frames} step={selected} title="Selected observation" />
    </>
  );
}

export function Recurrence({ frames }: ViewProps) {
  const [epsilon, choose] = useChoice("Radius ε", 2.5, [
    [1.5, "1.5"],
    [2.5, "2.5"],
    [4, "4"],
  ]);
  const [theiler, window] = useChoice("Exclude |i − j| ≤", 3, [
    [0, "0"],
    [3, "3"],
    [10, "10"],
  ]);
  const [picked, setPicked] = useState<Cell | null>(null);
  const x = m.stateVectors(frames);
  const r = m.recurrence(x, x, epsilon, theiler);
  const stats = m.quantify(r);
  return (
    <>
      <Controls>
        {choose}
        {window}
      </Controls>
      <p className="viz-note">
        Recurrence rate {fmt(stats.rate, 3)}, determinism{" "}
        {fmt(stats.determinism, 3)}, laminarity {fmt(stats.laminarity, 3)}{" "}
        (lines of length 2 or more).
      </p>
      <div className="viz-square">
        <Field
          label="Recurrence plot, time against time"
          grid={r}
          amplitude="linear"
          top={1}
          height={340}
          picked={picked}
          onPick={setPicked}
          columnLabel={(c) => `${c}s`}
          rowLabel={(c) => `${c}s`}
          describe={({ column, row }, v) => {
            const a = x[column];
            const b = x[row];
            return `Seconds ${column} and ${row}: ${
              a && b
                ? `distance ${fmt(m.distance(a, b), 3)}, ${v === null ? "excluded" : v ? "recurrent" : "not recurrent"}`
                : "undefined (warm-up or interruption)"
            }`;
          }}
        />
      </div>
      {picked && picked.column < frames.length && (
        <div className="viz-pair">
          <Snapshot frames={frames} step={picked.column} title="Window A" />
          <Snapshot
            frames={frames}
            step={Math.min(picked.row, frames.length - 1)}
            title="Window B"
          />
        </div>
      )}
    </>
  );
}

const families = [...new Set(m.featureIds.map((id) => m.baseFeatures[id][0]))];
export function Fingerprints({ frames, t }: ViewProps) {
  const [other, choose] = useChoice("Compare the cursor with", 0, [
    [0, "Nothing: show the cursor alone"],
    [10, "10 s earlier"],
    [30, "30 s earlier"],
    [60, "60 s earlier"],
  ]);
  const base = m.baseSeries(frames);
  const ids = m.featureIds
    .slice()
    .sort(
      (a, b) =>
        families.indexOf(m.baseFeatures[a][0]) -
        families.indexOf(m.baseFeatures[b][0]),
    );
  const table = m.horizons.map((h) =>
    ids.map((id) => m.normalize(m.rolling(base[id], h), "percentile")),
  );
  const grid = table.map((column) =>
    column.map((s) => {
      const a = s[t];
      if (!other) return a;
      const b = s[t - other];
      return a === null || b === null || b === undefined ? null : (a - b) / 2;
    }),
  );
  return (
    <>
      <Controls>{choose}</Controls>
      <Field
        label="Market state fingerprint: features by memory horizon"
        grid={grid}
        kind="diverging"
        amplitude="linear"
        top={1}
        flip={false}
        height={320}
        columnLabel={(c) => `${m.horizons[c]}s`}
        rowLabel={(r) => m.baseFeatures[ids[r]][1].slice(0, 9)}
        rowTicks={ids.map((_, i) => i)}
        describe={({ column, row }, v) => {
          const id = ids[row];
          const raw = m.rolling(base[id], m.horizons[column]);
          return `${m.baseFeatures[id].join(", ")}, ${m.horizons[column]} s: value ${fmt(raw[t])}${other ? `, earlier ${fmt(raw[t - other])}` : ""}, encoded ${fmt(v, 2)}`;
        }}
      />
    </>
  );
}

export function Raster({ frames, t }: ViewProps) {
  const [how, choose] = useChoice<m.Normalization>(
    "Normalization",
    "percentile",
    list(m.normalizations),
  );
  const [order, ordering] = useChoice("Row order", "family", [
    ["family", "By feature family"],
    ["similarity", "By similarity up to the cursor"],
  ]);
  const [family, filtering] = useChoice("Family", "All", [
    ["All", "All families"],
    ...families.map((f): [string, string] => [f, f]),
  ]);
  const [threshold, marking] = useChoice("Highlight", 0, [
    [0, "Everything"],
    [0.8, "Only |value| ≥ 0.8"],
  ]);
  const [picked, setPicked] = useState<Cell | null>(null);
  const bank = m
    .featureBank(frames)
    .filter((f) => family === "All" || f.family === family);
  const scaled = bank.map((f) => m.normalize(f.values, how));
  const rows =
    order === "similarity"
      ? m.orderBySimilarity(scaled)
      : bank.map((_, i) => i);
  const grid = frames.map((_, c) =>
    rows.map((i) => {
      const v = scaled[i][c];
      return v !== null && Math.abs(v) < threshold ? 0 : v;
    }),
  );
  const unusual = frames.map((_, c) => {
    const v = scaled.map((s) => s[c]).filter((s): s is number => s !== null);
    return v.length
      ? v.filter((s) => Math.abs(s) >= 0.8).length / v.length
      : null;
  });
  const step = Math.min(picked?.column ?? t, t);
  return (
    <>
      <Controls>
        {choose}
        {ordering}
        {filtering}
        {marking}
      </Controls>
      <p className="viz-note">{bank.length} features, one row each.</p>
      <Plot
        label="Share of features with unusual values"
        x="second"
        y="share with |value| ≥ 0.8"
        xDomain={[0, Math.max(1, t)]}
        lines={[
          {
            name: "Coordinated activity",
            tone: "gold",
            points: unusual.map((v, i) => (v === null ? null : [i, v])),
          },
        ]}
        height={120}
      />
      <Field
        label="Feature activation raster: features by time"
        grid={grid}
        kind="diverging"
        amplitude="linear"
        top={1}
        flip={false}
        height={420}
        picked={picked}
        onPick={setPicked}
        columnLabel={(c) => `${c}s`}
        rowLabel={(r) => bank[rows[r]]?.id ?? ""}
        describe={({ column, row }, v) => {
          const f = bank[rows[row]];
          return `Second ${column}, ${f.family}: ${f.name} = ${fmt(f.values[column])} (encoded ${fmt(v, 2)})`;
        }}
      />
      <Snapshot frames={frames} step={step} title="Underlying market state" />
    </>
  );
}

export function Analogues({ frames, t }: ViewProps) {
  const [length, choose] = useChoice("Compare", 1, [
    [1, "Single states"],
    [5, "5 s sequences"],
    [15, "15 s sequences"],
  ]);
  const [rank, setRank] = useState(0);
  const x = m.stateVectors(frames);
  const found = m.analogues(x, t, { length });
  const chosen = found[Math.min(rank, found.length - 1)];
  const path = (end: number): ([number, number] | null)[] =>
    Array.from({ length: 31 }, (_, i) => {
      const k = i - 20;
      const mid = frames[end + k]?.mid;
      const zero = frames[end]?.mid;
      return mid == null || zero == null ? null : [k, mid - zero];
    });
  return (
    <>
      <Controls>
        {choose}
        {found.length > 0 && (
          <Select
            label="Inspect"
            value={Math.min(rank, found.length - 1)}
            options={found.map((f, i): [number, string] => [
              i,
              `Second ${f.step}, distance ${fmt(f.distance, 3)}`,
            ])}
            onChange={setRank}
          />
        )}
      </Controls>
      {!chosen ? (
        <p className="viz-note">
          No earlier state is far enough in the past yet, or the state at the
          cursor is undefined.
        </p>
      ) : (
        <>
          <Plot
            label="Price paths aligned on the matched moment"
            x="seconds from the moment (only the past of the query)"
            y="mid change (ticks)"
            lines={[
              ...found.map((f, i): Line => ({
                name: i === 0 ? "Matches" : "",
                tone: "quiet",
                points: path(f.step).slice(0, 21),
              })),
              {
                name: "Selected",
                tone: "gold",
                points: path(chosen.step).slice(0, 21),
              },
              {
                name: "Query",
                tone: "ink",
                dashed: true,
                points: path(t).slice(0, 21),
              },
            ]}
            xDomain={[-20, 10]}
          />
          <div className="viz-pair">
            <Snapshot frames={frames} step={t} title="Query" />
            <Snapshot frames={frames} step={chosen.step} title="Match" />
          </div>
        </>
      )}
    </>
  );
}

export function Counterexamples({ frames, t }: ViewProps) {
  const [horizon, choose] = useChoice("Outcome horizon", 10, [
    [5, "5 s"],
    [10, "10 s"],
    [20, "20 s"],
  ]);
  const [revealed, setRevealed] = useState(false);
  const [flat, chooseFlat] = useChoice("Call a move ambiguous within", 1, [
    [0.5, "0.5 tick"],
    [1, "1 tick"],
    [3, "3 ticks"],
  ]);
  const x = m.stateVectors(frames);
  const found = m.analogues(x, t, { k: 8, horizon, separation: 5 });
  const rows = found.map((f) => {
    const move = m.outcome(frames, f.step, horizon)!;
    const group =
      move === null
        ? "unknown"
        : Math.abs(move) <= flat
          ? "ambiguous"
          : move > 0
            ? "rose"
            : "fell";
    return { ...f, move, group };
  });
  // The closest pair whose outcomes differ.
  const up = rows.find((r) => r.group === "rose");
  const other = rows.find((r) => r.group !== "rose" && r.group !== "unknown");
  return (
    <>
      <Controls>
        {choose}
        {chooseFlat}
        <button
          type="button"
          aria-pressed={revealed}
          onClick={() => setRevealed(!revealed)}
        >
          {revealed ? "Hide outcomes" : "Reveal outcomes"}
        </button>
      </Controls>
      <div className="table-scroll" tabIndex={0}>
        <table>
          <caption>
            The {rows.length} earlier states nearest to second {t}, none omitted
          </caption>
          <thead>
            <tr>
              <th>Second</th>
              <th>Distance</th>
              <th>Mid move after {horizon} s</th>
              <th>Group</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.step}>
                <td>{r.step}</td>
                <td>{fmt(r.distance, 3)}</td>
                <td>{revealed ? fmt(r.move) : "hidden"}</td>
                <td>{revealed ? r.group : "hidden"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {revealed &&
        (up && other ? (
          <>
            <p className="viz-note">
              Similar states, different outcomes. Feature differences (standard
              units, {up.step} minus {other.step}):{" "}
              {m.stateFeatures
                .map(
                  (id, i) =>
                    `${m.baseFeatures[id][1]} ${fmt(x[up.step]![i] - x[other.step]![i], 2)}`,
                )
                .join("; ")}
              .
            </p>
            <div className="viz-pair">
              <Snapshot frames={frames} step={up.step} title="Rose" />
              <Snapshot
                frames={frames}
                step={other.step}
                title={other.group === "fell" ? "Fell" : "Stayed (ambiguous)"}
              />
            </div>
          </>
        ) : (
          <p className="viz-note">
            The nearest states shown here do not include contradicting outcomes.
            That is not evidence that none exist.
          </p>
        ))}
    </>
  );
}

export function Surface({ frames, t, o }: ViewProps) {
  const lives = [2, 4, 8, 16, 32, 64];
  const [angle, setAngle] = useState(35);
  const [tilt, setTilt] = useState(35);
  const [slice, choose] = useChoice(
    "Cross-section at half-life",
    8,
    lives.map((l): [number, string] => [l, `${l} s`]),
  );
  const [from, count] = priceRange(frames, o.resolution);
  const profiles = lives.map((l) => {
    const p = m.pressure(frames, l)[t];
    return m
      .bucket(
        p.buy.map((b, i) => b + p.sell[i]).slice(from, from + count),
        o.resolution,
      )
      .map((v) => v ?? 0);
  });
  const top = Math.max(1e-9, ...profiles.flat());
  const rad = (angle * Math.PI) / 180;
  const el = (tilt * Math.PI) / 180;
  const n = profiles[0].length;
  // Orthographic projection of (price, horizon, activity).
  const project = (
    price: number,
    horizon: number,
    value: number,
  ): [number, number] => {
    const x = price / Math.max(1, n - 1) - 0.5;
    const y = horizon / (lives.length - 1) - 0.5;
    const z = (value / top) * 0.7;
    return [
      x * Math.cos(rad) - y * Math.sin(rad),
      z * Math.cos(el) + (x * Math.sin(rad) + y * Math.cos(rad)) * Math.sin(el),
    ];
  };
  return (
    <>
      <Controls>
        <label>
          <span>Rotate: {angle}°</span>
          <input
            type="range"
            min={-90}
            max={90}
            step={5}
            value={angle}
            onChange={(e) => setAngle(Number(e.target.value))}
          />
        </label>
        <label>
          <span>Tilt: {tilt}°</span>
          <input
            type="range"
            min={0}
            max={90}
            step={5}
            value={tilt}
            onChange={(e) => setTilt(Number(e.target.value))}
          />
        </label>
        {choose}
      </Controls>
      <div className="viz-pair">
        <Plot
          label="Three-dimensional surface: price, memory horizon and executed activity"
          x="projected"
          y="projected"
          bare
          xDomain={[-0.75, 0.75]}
          yDomain={[-0.6, 1]}
          height={300}
          lines={[
            ...profiles.map((p, h): Line => ({
              name: h
                ? ""
                : "One curve per half-life; the selected one is light",
              tone: lives[h] === slice ? "ink" : "gold",
              points: p.map((v, i) => project(i, h, v)),
            })),
            ...profiles[0].map((_, i): Line => ({
              name: "",
              tone: "quiet",
              points: profiles.map((p, h) => project(i, h, p[i])),
            })),
          ]}
        />
        <Field
          label="The same quantity as a flat field: price against memory horizon"
          grid={profiles}
          scale={o.scale}
          amplitude={o.amplitude}
          columnLabel={(c) => `${lives[c]}s`}
          rowLabel={(r) => String(LOW + from + r * o.resolution)}
          describe={({ column, row }, v) =>
            `Half-life ${lives[column]} s, price ${priceOf(from, row, o.resolution)}: ${fmt(v)}`
          }
        />
      </div>
      <Plot
        label={`Cross-section at half-life ${slice} seconds`}
        x="price"
        y="decayed executed quantity"
        lines={[
          {
            name: `${slice} s`,
            tone: "gold",
            points: profiles[lives.indexOf(slice)].map((v, i) => [
              LOW + from + i * o.resolution,
              v,
            ]),
          },
        ]}
        height={150}
      />
    </>
  );
}

export function Zones({ frames, t, o }: ViewProps) {
  const lives = [8, 30, 120];
  const [sigma, choose] = useChoice("Price smoothing σ", 1, [
    [0, "none"],
    [1, "1 tick"],
    [2, "2 ticks"],
  ]);
  const [from, count] = priceRange(frames);
  const profiles = lives.map((l) => {
    const p = m.pressure(frames, l)[t];
    return m.smooth(
      p.buy.map((b, i) => b + p.sell[i]).slice(from, from + count),
      sigma,
    );
  });
  const found = profiles.map((p) => m.peaks(p));
  const bars: Bar[] = found.flatMap((peaks, h) =>
    peaks.map((i) => {
      const agree = found.filter((f) =>
        f.some((j) => Math.abs(i - j) <= 1),
      ).length;
      return {
        x0: h + 0.1,
        x1: h + 0.9,
        y0: LOW + from + i - 0.45,
        y1: LOW + from + i + 0.45,
        tone: "gold" as const,
        opacity: agree / lives.length,
        text: `Half-life ${lives[h]} s: activity peak at ${LOW + from + i} (mass ${fmt(profiles[h][i])}); ${agree} of ${lives.length} horizons agree within one tick`,
      };
    }),
  );
  const mid = frames[t]?.mid;
  return (
    <>
      <Controls>{choose}</Controls>
      <Plot
        label="Activity peaks at three memory horizons"
        x={`horizon: ${lives.map((l) => `${l} s`).join(" · ")}`}
        y="price"
        xDomain={[0, 3]}
        yDomain={[LOW + from - 1, LOW + from + count]}
        bars={bars}
        height={260}
      >
        {(sx, sy) =>
          mid != null && (
            <line
              className="viz-cursor"
              x1={sx(0)}
              x2={sx(3)}
              y1={sy(mid)}
              y2={sy(mid)}
            />
          )
        }
      </Plot>
      <Plot
        label="Smoothed activity profiles"
        x="price"
        y="decayed executed quantity"
        lines={profiles.map((p, h): Line => ({
          name: `half-life ${lives[h]} s`,
          tone: (["buy", "gold", "absorption"] as const)[h],
          dashed: h === 2,
          points: p.map((v, i) => [LOW + from + i, v]),
        }))}
        height={170}
      />
      <p className="viz-note">
        A peak is a measurement of past activity. Reading it as support or
        resistance is a hypothesis.
        {o.resolution > 1 && " Price binning is not applied."}
      </p>
    </>
  );
}
