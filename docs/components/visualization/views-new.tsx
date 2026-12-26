"use client";
// Concepts introduced by this proposal. None comes from the original notes.
import { useMemo, useState } from "react";
import { LOW, STEPS } from "@/lib/visualization";
import * as m from "@/lib/visualization-measures";
import { Field, fmt, Plot, type Bar, type Line } from "./primitives";
import {
  Controls,
  priceOf,
  priceRange,
  Snapshot,
  useChoice,
  type ViewProps,
} from "./shared";

const mid = (frames: ViewProps["frames"]): Line => ({
  name: "Mid",
  tone: "ink",
  points: frames.map((f) => (f.mid === null ? null : [f.step, f.mid])),
});

export function RecordSection({ frames }: ViewProps) {
  const [minimum, choose] = useChoice("Consumptions of at least", 5, [
    [3, "3 units"],
    [5, "5 units"],
    [8, "8 units"],
  ]);
  const traces = m.refillTraces(frames, 15, minimum);
  const shown = traces.slice(-24);
  return (
    <>
      <Controls>{choose}</Controls>
      <Plot
        label="Refill record section: depth after consumption, one trace per event"
        x="seconds after consumption"
        y="event, oldest at the bottom; height within a row is depth ÷ depth before"
        xDomain={[0, 14]}
        yDomain={[-0.5, Math.max(1, shown.length) + 0.5]}
        height={380}
        lines={shown.map((r, i): Line => ({
          name: i ? "" : "Depth ÷ depth before, capped at 1.5",
          tone: r.recovered === null ? "sell" : "gold",
          points: r.trace.map((v, k) =>
            v === null ? null : [k, i + Math.min(1.5, v) * 0.6],
          ),
        }))}
        points={shown.flatMap((r, i) =>
          r.recovered === null
            ? []
            : [
                {
                  x: r.recovered,
                  y: i + Math.min(1.5, r.trace[r.recovered]!) * 0.6,
                  size: 3,
                  text: `Second ${r.step}, price ${r.price}: ${r.eaten} consumed, back to 80% after ${r.recovered} s`,
                },
              ],
        )}
      />
      <p className="viz-note">
        Last {shown.length} of {traces.length} events. Orange traces have not
        regained 80% within what has been observed: that is censored, not a
        recovery time of zero.
      </p>
    </>
  );
}

export function LevelDiagram({ frames, t, o }: ViewProps) {
  const state = useMemo(
    () => m.memory(frames, o.halfLife),
    [frames, o.halfLife],
  );
  const points = (state[t] ?? []).flatMap((l, i) =>
    l.occupancy === null || l.turnover === null
      ? []
      : [
          {
            x: l.occupancy,
            y: Math.log10(1 + l.turnover),
            size: 2 + Math.sqrt(l.current ?? 0) / 1.3,
            shape: l.current === null ? ("ring" as const) : ("dot" as const),
            tone:
              (l.bidShare ?? 0) >= 0.5 ? ("buy" as const) : ("sell" as const),
            text: `Price ${LOW + i}: occupancy ${fmt(l.occupancy, 2)}, turnover ${fmt(l.turnover, 2)}, size now ${l.current ?? "unobserved"}, peak ${fmt(l.peak)}`,
          },
        ],
  );
  return (
    <Plot
      label="Level diagram: persistence against turnover, one mark per price"
      x="occupancy (share of observed seconds)"
      y="log10(1 + turnover)"
      xDomain={[0, 1.05]}
      // Fixed, so that side-by-side panels can be compared.
      yDomain={[0, 2]}
      points={points}
      height={320}
    />
  );
}

export function Barcode({ frames, t }: ViewProps) {
  const [which, choose] = useChoice<"bid" | "ask">("Side", "ask", [
    ["ask", "Offers"],
    ["bid", "Bids"],
  ]);
  const [from, count] = priceRange(frames);
  const at = (step: number) => {
    const f = frames[step];
    return f.depth
      .map((v, i) => (f.side[i] === which ? (v ?? 0) : 0))
      .slice(from, from + count);
  };
  const profile = at(t);
  const bars = m.barcode(profile).filter((b) => b.birth > b.death);
  return (
    <>
      <Controls>{choose}</Controls>
      <div className="viz-pair">
        <Plot
          label="Depth profile now"
          x="price"
          y="displayed size"
          lines={[
            {
              name: "Depth",
              tone: which === "bid" ? "buy" : "sell",
              points: profile.map((v, i) => [LOW + from + i, v]),
            },
          ]}
        />
        <Plot
          label="Persistence barcode of the profile"
          x="depth value (bar runs from merge height to peak height)"
          y="peaks, most persistent first"
          yDomain={[-bars.length - 0.5, 0.5]}
          bars={bars.map((b, i) => ({
            x0: b.death,
            x1: b.birth,
            y0: -i - 0.3,
            y1: -i + 0.3,
            tone: "gold",
            text: `Peak at ${LOW + from + b.peak}: height ${b.birth}, merges at ${b.death}, persistence ${b.birth - b.death}`,
          }))}
        />
      </div>
      <Plot
        label="Most persistent peak over time"
        x="second"
        y="persistence of the three largest peaks"
        xDomain={[0, STEPS]}
        points={frames.flatMap((f) =>
          f.valid
            ? m
                .barcode(at(f.step))
                .filter((b) => b.birth > b.death)
                .slice(0, 3)
                .map((b) => ({
                  x: f.step,
                  y: b.birth - b.death,
                  size: 2.5,
                  text: `Second ${f.step}: peak at ${LOW + from + b.peak}, persistence ${b.birth - b.death}`,
                }))
            : [],
        )}
        height={160}
      />
    </>
  );
}

export function Cadence({ frames, o }: ViewProps) {
  const [what, choose] = useChoice("Signal", "buy", [
    ["buy", "Bought quantity"],
    ["sell", "Sold quantity"],
    ["updates", "Book updates"],
  ]);
  const signal = frames.map((f) =>
    what === "updates" ? f.updates : m.sum(what === "buy" ? f.buy : f.sell),
  );
  const grid = m.spectrogram(signal);
  return (
    <>
      <Controls>{choose}</Controls>
      <Field
        label="Cadence spectrogram: period against time"
        grid={grid}
        scale={o.scale}
        amplitude="linear"
        columnLabel={(c) => `${c}s`}
        rowLabel={(r) => `${m.periods[r]}s`}
        rowTicks={m.periods.map((_, i) => i)}
        describe={({ column, row }, v) =>
          v === null
            ? `Second ${column}: the 48 s window is not yet full`
            : `Window ending ${column} s, period ${m.periods[row]} s: amplitude ${fmt(v, 3)}`
        }
      />
      <Plot
        label="The signal itself"
        x="second"
        y="quantity per second"
        xDomain={[0, STEPS]}
        bars={signal.map((v, i) => ({
          x0: i,
          x1: i + 0.8,
          y0: 0,
          y1: v,
          tone: "gold",
          text: `Second ${i}: ${v}`,
        }))}
        height={130}
      />
    </>
  );
}

export function River({ frames }: ViewProps) {
  const rows = m.budget(frames);
  const flows = rows.flatMap((r, i): Bar[] => {
    const bar = (
      y0: number,
      y1: number,
      tone: Bar["tone"],
      name: string,
      hollow = false,
    ): Bar => ({
      x0: i,
      x1: i + 0.85,
      y0,
      y1,
      tone,
      hollow,
      text: `Second ${i}: ${name} ${Math.abs(y1 - y0)}; depth after ${r.depth}`,
    });
    return [
      ...(r.added ? [bar(0, r.added, "gold", "added")] : []),
      ...(r.consumed ? [bar(0, -r.consumed, "absorption", "consumed")] : []),
      ...(r.withdrawn
        ? [
            bar(
              -r.consumed,
              -r.consumed - r.withdrawn,
              "quiet",
              "withdrawn",
              true,
            ),
          ]
        : []),
    ];
  });
  return (
    <>
      <Plot
        label="Depth budget: additions above the line, consumption and withdrawal below"
        x="second"
        y="quantity (filled violet consumed, outlined withdrawn)"
        xDomain={[0, STEPS]}
        bars={flows}
        height={240}
      />
      <Plot
        label="Observed depth and its coverage adjustments"
        x="second"
        y="quantity"
        xDomain={[0, STEPS]}
        lines={[
          {
            name: "Observed depth",
            tone: "gold",
            points: rows.map((r, i) => (frames[i].valid ? [i, r.depth] : null)),
          },
          {
            name: "Change due to coverage moving",
            tone: "ink",
            dashed: true,
            points: rows.map((r, i) => [i, r.coverage]),
          },
        ]}
        height={170}
      />
    </>
  );
}

export function Hysteresis({ frames, t }: ViewProps) {
  const [window, choose] = useChoice("Loop over", 0, [
    [0, "the whole replay"],
    [48, "the last 48 s"],
    [24, "the last 24 s"],
  ]);
  const { path, area } = m.hysteresis(
    frames,
    window ? Math.max(0, t - window) : 0,
  );
  const [picked, setPicked] = useState<number | null>(null);
  return (
    <>
      <Controls>{choose}</Controls>
      <Plot
        label="Impact hysteresis loop: mid price against cumulative signed volume"
        x="cumulative bought minus sold"
        y="mid price"
        lines={[
          {
            name: "Path",
            tone: "gold",
            points: path.map((p) => [p.x, p.y]),
          },
        ]}
        points={path.map((p) => ({
          x: p.x,
          y: p.y,
          size: p.step === t ? 7 : 2.5,
          shape: p.step === t ? "ring" : "dot",
          text: `Second ${p.step}: signed volume ${p.x}, mid ${p.y}`,
        }))}
        onPick={(i) => setPicked(path[i]?.step ?? null)}
        height={320}
      />
      <p className="viz-note">
        Signed area of the path, closed by a straight line: {fmt(area)}{" "}
        unit-ticks. It depends on the window chosen.
      </p>
      {picked !== null && picked <= t && (
        <Snapshot frames={frames} step={picked} title="Selected observation" />
      )}
    </>
  );
}

export function Schlieren({ frames, o }: ViewProps) {
  const [what, choose] = useChoice("Gradient", "time", [
    ["time", "Change in time"],
    ["price", "Change across price"],
    ["both", "Magnitude of both"],
  ]);
  const g = m.gradients(frames);
  const [from, count] = priceRange(frames);
  const grid = g.map((column) =>
    column.slice(from, from + count).map((v) => {
      if (!v) return null;
      if (what === "time") return v.time;
      if (what === "price") return v.price;
      return Math.hypot(v.time, v.price);
    }),
  );
  return (
    <>
      <Controls>{choose}</Controls>
      <Field
        label="Book schlieren: gradient of displayed depth"
        grid={grid}
        kind={what === "both" ? "sequential" : "diverging"}
        scale={o.scale}
        amplitude={o.amplitude}
        columnLabel={(c) => `${c}s`}
        rowLabel={(r) => String(LOW + from + r)}
        describe={({ column, row }, v) =>
          `Second ${column}, price ${priceOf(from, row)}: ${v === null ? "undefined next to unobserved depth" : fmt(v)}`
        }
      />
    </>
  );
}

export function Pyramid({ frames, episodes, t }: ViewProps) {
  const table = m.agePyramid(episodes, frames[t]);
  const names = m.cohorts.map(([a, b]) =>
    b === Infinity ? `over ${a - 1} s` : `${a} to ${b} s`,
  );
  return (
    <>
      <Plot
        label="Liquidity age pyramid: displayed depth by age of its level spell"
        x="size (bids left, offers right)"
        y="age cohort, youngest at the bottom"
        yDomain={[-0.6, 3.6]}
        bars={table.flatMap((row, i) =>
          (["bid", "ask"] as const).map((side) => ({
            x0: 0,
            x1: side === "bid" ? -row[side] : row[side],
            y0: i - 0.35,
            y1: i + 0.35,
            tone: side === "bid" ? ("buy" as const) : ("sell" as const),
            text: `${names[i]}: ${row[side]} on the ${side} side; ${row.censored} of the cohort total has an unknown start`,
          })),
        )}
        height={220}
      />
      <ul className="viz-note">
        {table.map((row, i) => (
          <li key={i}>
            {names[i]}: bids {row.bid}, offers {row.ask}, of which unknown start{" "}
            {row.censored}
          </li>
        ))}
      </ul>
    </>
  );
}

export function Isochrones({ frames, o }: ViewProps) {
  const since = m.sinceTrade(frames);
  const [from, count] = priceRange(frames);
  const bands = [2, 5, 15, 30, 60];
  // Banded ages make contours; never traded stays hatched.
  const grid = since.map((c) =>
    c
      .slice(from, from + count)
      .map((v) =>
        v === null
          ? null
          : (bands.length - bands.filter((b) => v >= b).length + 1) /
            (bands.length + 1),
      ),
  );
  return (
    <Field
      label="Execution isochrones: how long ago each price last traded"
      grid={grid}
      scale={o.scale}
      amplitude="linear"
      top={1}
      columnLabel={(c) => `${c}s`}
      rowLabel={(r) => String(LOW + from + r)}
      describe={({ column, row }) => {
        const v = since[column]?.[from + row];
        return `Second ${column}, price ${priceOf(from, row)}: ${v === null || v === undefined ? "no execution seen at this price" : `last traded ${v} s earlier`}`;
      }}
    />
  );
}

export function PhaseFold({ frames }: ViewProps) {
  const [period, choose] = useChoice(
    "Candidate period",
    8,
    m.periods.map((p): [number, string] => [p, `${p} s`]),
  );
  const [side, sideChoice] = useChoice("Executions", "buy", [
    ["buy", "Buying"],
    ["sell", "Selling"],
  ]);
  const signal = frames.map((f) => m.sum(side === "buy" ? f.buy : f.sell));
  const folded = m.fold(signal, period);
  const top = Math.max(1, ...folded.bins);
  const scan = m.periods.map((p) => [p, m.fold(signal, p).strength ?? 0]);
  const point = (k: number, r: number): [number, number] => {
    const a = (2 * Math.PI * k) / period;
    return [r * Math.sin(a), r * Math.cos(a)];
  };
  return (
    <>
      <Controls>
        {choose}
        {sideChoice}
      </Controls>
      <div className="viz-pair viz-square">
        <Plot
          label="Phase-folded execution dial"
          x="phase 0 at the top, clockwise"
          y="quantity"
          xDomain={[-1.15, 1.15]}
          yDomain={[-1.15, 1.15]}
          height={300}
          points={folded.bins.map((v, k) => {
            const [x, y] = point(k, v / top);
            return {
              x,
              y,
              size: 4,
              text: `Phase ${k} of ${period}: ${v} units`,
            };
          })}
        >
          {(sx, sy) => (
            <>
              {folded.bins.map((v, k) => {
                const [x, y] = point(k, v / top);
                return (
                  <line
                    key={k}
                    className="viz-line viz-gold"
                    x1={sx(0)}
                    y1={sy(0)}
                    x2={sx(x)}
                    y2={sy(y)}
                  />
                );
              })}
              {folded.strength !== null && (
                <line
                  className="viz-line viz-ink"
                  strokeWidth={3}
                  x1={sx(0)}
                  y1={sy(0)}
                  x2={sx(point(folded.phase, folded.strength)[0])}
                  y2={sy(point(folded.phase, folded.strength)[1])}
                />
              )}
            </>
          )}
        </Plot>
        <Plot
          label="Phase strength at each candidate period"
          x="period (s)"
          y="resultant length R, 0 to 1"
          yDomain={[0, 1]}
          lines={[
            { name: "R", tone: "gold", points: scan as [number, number][] },
          ]}
          height={300}
        />
      </div>
      <p className="viz-note">
        R = {fmt(folded.strength, 2)} at {period} s. Scanning many periods will
        find some strength by chance.
      </p>
    </>
  );
}

export function Triggered({ frames, o }: ViewProps) {
  const [minimum, choose] = useChoice("Trigger on executions of at least", 7, [
    [3, "3 units"],
    [7, "7 units"],
    [9, "9 units"],
  ]);
  const { grid, events, lags, reach } = m.triggeredAverage(frames, minimum);
  return (
    <>
      <Controls>{choose}</Controls>
      <p className="viz-note">
        {events} triggering executions. Averages use only lags already observed.
      </p>
      <Field
        label="Trade-triggered average of depth change around large executions"
        grid={grid}
        kind="diverging"
        amplitude={o.amplitude}
        columnLabel={(c) => `${c - lags}s`}
        rowLabel={(r) => `${r - reach}`}
        describe={({ column, row }, v) =>
          `Lag ${column - lags} s, ${row - reach} ticks beyond the execution in the aggressor's direction: mean depth change ${fmt(v, 3)}`
        }
      />
    </>
  );
}

export function Correlogram({ frames }: ViewProps) {
  const [window, choose] = useChoice("Window", 30, [
    [20, "20 s"],
    [30, "30 s"],
    [60, "60 s"],
  ]);
  const grid = m.correlogram(frames, window);
  return (
    <>
      <Controls>{choose}</Controls>
      <Field
        label="Flow and response correlogram: lag against time"
        grid={grid}
        kind="diverging"
        amplitude="linear"
        top={1}
        columnLabel={(c) => `${c}s`}
        rowLabel={(r) => `${r - 8}s`}
        describe={({ column, row }, v) =>
          `Window ending ${column} s, price lags flow by ${row - 8} s: correlation ${fmt(v, 2)}`
        }
      />
      <Plot
        label="Mid price for reference"
        x="second"
        y="mid"
        xDomain={[0, STEPS]}
        lines={[mid(frames)]}
        height={130}
      />
    </>
  );
}
