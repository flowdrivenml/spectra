"use client";
// Small SVG charts of the optimization demonstrations.
import { useState } from "react";
import {
  objectives,
  type Objective,
  type Ranked,
} from "@/lib/benchmark/optimize";

export const colors = ["var(--blue)", "var(--orange)", "var(--cyan)"];

export function num(v: number) {
  if (!Number.isFinite(v)) return "-";
  return v.toLocaleString("en-US", {
    maximumSignificantDigits: Math.abs(v) >= 1000 ? 6 : 3,
  });
}
export const show = (value: number, key: Objective) =>
  num(value * objectives[key].scale) + " " + objectives[key].unit;
export const describe = (c: Record<string, unknown>) =>
  Object.entries(c)
    .map(([k, v]) => k + "=" + v)
    .join(", ");

export function Badge({ imported = false }: { imported?: boolean }) {
  return (
    <span className="illustrative">
      {imported ? "Imported data, unverified" : "Illustrative data"}
    </span>
  );
}

/** Horizontal bars with the value printed beside each. */
export function Bars({
  rows,
}: {
  rows: { label: string; value: number; text: string; color?: string }[];
}) {
  const max = Math.max(...rows.map((r) => r.value), 0) || 1;
  return (
    <div className="bench-bars">
      {rows.map((r) => (
        <div key={r.label} title={r.label + ": " + r.text}>
          <span>{r.label}</span>
          <span className="track">
            <span
              style={{
                width: (100 * r.value) / max + "%",
                background: r.color ?? colors[0],
              }}
            />
          </span>
          <span className="value">{r.text}</span>
        </div>
      ))}
    </div>
  );
}

const W = 640;
const H = 300;
const L = 70;
const B = 40;

function scale(values: number[], from: number, to: number, log: boolean) {
  const f = (v: number) => (log ? Math.log(v) : v);
  let lo = Math.min(...values.map(f));
  let hi = Math.max(...values.map(f));
  if (lo === hi) [lo, hi] = [lo - 1, hi + 1];
  const pad = (hi - lo) * 0.05;
  lo -= pad;
  hi += pad;
  const at = (v: number) => from + ((f(v) - lo) / (hi - lo)) * (to - from);
  const ticks = Array.from({ length: 5 }, (_, i) => {
    const t = lo + ((hi - lo) * (i + 0.5)) / 5;
    return log ? Math.exp(t) : t;
  });
  return { at, ticks };
}

function Axes({
  x,
  y,
  xLabel,
  yLabel,
}: {
  x?: ReturnType<typeof scale>;
  y: ReturnType<typeof scale>;
  xLabel: string;
  yLabel: string;
}) {
  return (
    <g aria-hidden="true">
      {y.ticks.map((t) => (
        <g key={t}>
          <line
            className="gridline"
            x1={L}
            x2={W - 8}
            y1={y.at(t)}
            y2={y.at(t)}
          />
          <text x={L - 6} y={y.at(t) + 4} textAnchor="end">
            {num(t)}
          </text>
        </g>
      ))}
      {x?.ticks.map((t) => (
        <text key={t} x={x.at(t)} y={H - B + 16} textAnchor="middle">
          {num(t)}
        </text>
      ))}
      <text x={(L + W) / 2} y={H - 6} textAnchor="middle">
        {xLabel}
      </text>
      <text x={4} y={12}>
        {yLabel}
      </text>
    </g>
  );
}

export interface Series {
  name: string;
  values: (number | null)[];
  band?: [number, number][];
}

/** Lines over ordered categories, with a hover readout and a data table. */
export function Lines({
  title,
  categories,
  series,
  xLabel,
  yLabel,
  log = false,
}: {
  title: string;
  categories: (string | number)[];
  series: Series[];
  xLabel: string;
  yLabel: string;
  log?: boolean;
}) {
  const [hover, setHover] = useState<number>();
  const values = series.flatMap((s) => [
    ...s.values.filter((v): v is number => v !== null),
    ...(s.band?.flat() ?? []),
  ]);
  if (!values.length) return <p>No eligible values to draw.</p>;
  const y = scale(values, H - B, 22, log);
  const step = (W - L - 20) / Math.max(1, categories.length - 1);
  const x = (i: number) => L + 10 + i * step;
  return (
    <div className="bench-chart">
      <p className="chart-title">{title}</p>
      {series.length > 1 && (
        <ul className="legend">
          {series.map((s, i) => (
            <li key={s.name}>
              <span style={{ background: colors[i % 3] }} />
              {s.name}
            </li>
          ))}
        </ul>
      )}
      <div className="scroll">
        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={title}>
          <Axes y={y} xLabel={xLabel} yLabel={yLabel} />
          {categories.map((c, i) => (
            <text key={c} x={x(i)} y={H - B + 16} textAnchor="middle">
              {c}
            </text>
          ))}
          {series.map((s, n) => (
            <g key={s.name} style={{ color: colors[n % 3] }}>
              {s.band?.map(([lo, hi], i) => (
                <line
                  key={i}
                  x1={x(i)}
                  x2={x(i)}
                  y1={y.at(lo)}
                  y2={y.at(hi)}
                  stroke="currentColor"
                  strokeWidth={6}
                  opacity={0.35}
                />
              ))}
              <polyline
                fill="none"
                stroke="currentColor"
                strokeWidth={2}
                strokeDasharray={["", "6 3", "2 3"][n % 3]}
                points={s.values
                  .flatMap((v, i) => (v === null ? [] : [x(i) + "," + y.at(v)]))
                  .join(" ")}
              />
              {s.values.map(
                (v, i) =>
                  v !== null && (
                    <circle
                      key={i}
                      cx={x(i)}
                      cy={y.at(v)}
                      r={4}
                      fill="currentColor"
                    />
                  ),
              )}
            </g>
          ))}
          {hover !== undefined && (
            <line
              className="cursor"
              x1={x(hover)}
              x2={x(hover)}
              y1={18}
              y2={H - B}
            />
          )}
          {categories.map((c, i) => (
            <rect
              key={c}
              x={x(i) - step / 2}
              y={0}
              width={step}
              height={H - B}
              fill="transparent"
              onMouseEnter={() => setHover(i)}
              onClick={() => setHover(i)}
            />
          ))}
        </svg>
      </div>
      <p className="readout">
        {hover === undefined || hover >= categories.length
          ? "Point at the chart, or open the table, to read values."
          : categories[hover] +
            ": " +
            series
              .map((s) =>
                s.values[hover] === null || s.values[hover] === undefined
                  ? s.name + " no eligible value"
                  : s.name + " " + num(s.values[hover]),
              )
              .join("; ")}
      </p>
      <details>
        <summary>Table of values (illustrative unless imported)</summary>
        <div className="scroll">
          <table>
            <thead>
              <tr>
                <th>{xLabel}</th>
                {series.map((s) => (
                  <th key={s.name}>{s.name}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {categories.map((c, i) => (
                <tr key={c}>
                  <td>{c}</td>
                  {series.map((s) => (
                    <td key={s.name}>
                      {s.values[i] === null ? "-" : num(s.values[i]!)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  );
}

/** Two objectives on logarithmic axes. Shape and fill carry the state. */
export function Scatter({
  points,
  xKey,
  yKey,
  front,
  excluded,
  preferredId,
  selected,
  onSelect,
}: {
  points: Ranked[];
  xKey: Objective;
  yKey: Objective;
  front: Set<string>;
  excluded: Set<string>;
  preferredId?: string;
  selected?: string;
  onSelect: (id: string) => void;
}) {
  if (!points.length) return <p>No eligible results to draw.</p>;
  const at = (r: Ranked, k: Objective) => r.metrics[k] * objectives[k].scale;
  const x = scale(
    points.map((r) => at(r, xKey)),
    L + 8,
    W - 12,
    true,
  );
  const y = scale(
    points.map((r) => at(r, yKey)),
    H - B,
    20,
    true,
  );
  const axis = (k: Objective) =>
    `${objectives[k].label}, ${objectives[k].unit} (log; ${objectives[k].goal === "max" ? "more" : "less"} is better)`;
  const line = points
    .filter((r) => front.has(r.id))
    .sort((a, b) => at(a, xKey) - at(b, xKey));
  return (
    <div className="bench-chart">
      <ul className="legend">
        <li>
          <i className="mark front" /> Non-dominated
        </li>
        <li>
          <i className="mark" /> Dominated
        </li>
        <li>
          <i className="mark out" /> Violates a limit
        </li>
        <li>
          <i className="mark pick" /> Preferred
        </li>
      </ul>
      <div className="scroll">
        <svg
          viewBox={`0 0 ${W} ${H}`}
          role="group"
          aria-label={"Scatter of " + axis(xKey) + " against " + axis(yKey)}
        >
          <Axes x={x} y={y} xLabel={axis(xKey)} yLabel={axis(yKey)} />
          {line.length > 1 && (
            <polyline
              className="frontline"
              points={line
                .map((r) => x.at(at(r, xKey)) + "," + y.at(at(r, yKey)))
                .join(" ")}
            />
          )}
          {points.map((r) => {
            const cx = x.at(at(r, xKey));
            const cy = y.at(at(r, yKey));
            const kind = excluded.has(r.id)
              ? "out"
              : front.has(r.id)
                ? "front"
                : "rest";
            return (
              <g
                key={r.id}
                className={"point " + kind}
                onClick={() => onSelect(r.id)}
              >
                <title>
                  {r.id +
                    ": " +
                    show(r.metrics[xKey], xKey) +
                    ", " +
                    show(r.metrics[yKey], yKey)}
                </title>
                <circle cx={cx} cy={cy} r={9} fill="transparent" />
                {kind === "out" ? (
                  <path d={`M${cx - 3} ${cy - 3}l6 6m0 -6l-6 6`} />
                ) : (
                  <circle cx={cx} cy={cy} r={kind === "front" ? 5 : 3.5} />
                )}
                {r.id === preferredId && (
                  <path
                    className="pick"
                    d={`M${cx} ${cy - 11}L${cx + 11} ${cy}L${cx} ${cy + 11}L${cx - 11} ${cy}Z`}
                  />
                )}
                {r.id === selected && (
                  <circle className="chosen" cx={cx} cy={cy} r={9} />
                )}
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
}
