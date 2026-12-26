"use client";
import { useMemo, useState } from "react";
import { scenarios, stream, type ScenarioId } from "@/data/market";
import {
  drivers,
  impactBars,
  impactFits,
  rss,
  type Driver,
} from "@/lib/features/lab";
import { Choice, Lines, Slider, format } from "./shared";

function Scatter({
  points,
  lines,
}: {
  points: { x: number; y: number }[];
  lines: { a: number; b: number; tone: string }[];
}) {
  const xs = Math.max(1, ...points.map((p) => Math.abs(p.x)));
  const ys = Math.max(1, ...points.map((p) => Math.abs(p.y)));
  const x = (v: number) => 320 + (v / xs) * 310;
  const y = (v: number) => 130 - (v / ys) * 115;
  return (
    <svg
      viewBox="0 0 640 260"
      role="img"
      aria-label="Price change against the driver, one point per bar, with fitted lines"
    >
      <line className="zero" x1={0} x2={640} y1={130} y2={130} />
      <line className="zero" x1={320} x2={320} y1={0} y2={260} />
      {points.map((p, i) => (
        <circle
          key={i}
          className={p.x >= 0 ? "buy" : "sell"}
          cx={x(p.x)}
          cy={y(p.y)}
          r={3}
        />
      ))}
      {lines.map((l) => (
        <line
          key={l.tone}
          className={l.tone}
          x1={x(-xs)}
          y1={y(l.a - l.b * xs)}
          x2={x(xs)}
          y2={y(l.a + l.b * xs)}
        />
      ))}
      <text x={8} y={14}>
        Δmid up to {format(ys)} ticks
      </text>
      <text x={632} y={254} textAnchor="end">
        driver up to ±{format(xs)}
      </text>
    </svg>
  );
}

export default function ImpactLab() {
  const [scenario, setScenario] = useState<ScenarioId>("mixed");
  const [driver, setDriver] = useState<Driver>("signed");
  const [trades, setTrades] = useState(5);
  const [window, setWindow] = useState(12);
  const [halfLife, setHalfLife] = useState(8);
  const [at, setAt] = useState<number>();

  const events = useMemo(() => stream(scenario), [scenario]);
  const points = useMemo(
    () => impactBars(events, trades, driver),
    [events, trades, driver],
  );
  const fits = useMemo(
    () => impactFits(points, window, halfLife),
    [points, window, halfLife],
  );
  const last = points.length - 1;
  const cursor = Math.min(at ?? last, last);
  const fit = fits[cursor];
  const seen = points.slice(0, cursor + 1);
  const origin = fit?.origin ?? null;
  const line = fit?.intercept ?? null;

  return (
    <figure className="lab feat flab not-prose" aria-label="Impact lab">
      <figcaption>
        <strong>Market impact estimators</strong>
        <span className="illustrative">Illustrative synthetic data</span>
      </figcaption>
      <div className="lab-controls">
        <Choice
          label="Input stream"
          value={scenario}
          options={Object.entries(scenarios) as [ScenarioId, string][]}
          onChange={setScenario}
        />
        <Choice
          label="Pressure driver"
          value={driver}
          options={(Object.keys(drivers) as Driver[]).map((k) => [
            k,
            drivers[k][0],
          ])}
          onChange={setDriver}
        />
        <Slider
          label="Trades per bar"
          value={trades}
          min={1}
          max={20}
          onChange={setTrades}
        />
        <Slider
          label="Rolling window (bars)"
          value={window}
          min={3}
          max={60}
          onChange={setWindow}
        />
        <Slider
          label="Recursive half-life (bars)"
          value={halfLife}
          min={1}
          max={60}
          onChange={setHalfLife}
        />
        {last >= 0 && (
          <label className="lab-scrub">
            Bar {cursor + 1} of {points.length}
            <input
              type="range"
              min={0}
              max={last}
              value={cursor}
              onChange={(e) => setAt(Number(e.target.value))}
            />
          </label>
        )}
      </div>
      <Scatter
        points={seen}
        lines={[
          ...(line ? [{ ...line, tone: "statistic" }] : []),
          ...(origin !== null ? [{ a: 0, b: origin, tone: "threshold" }] : []),
        ]}
      />
      <p className="flab-legend">
        <span data-tone="statistic">with intercept</span>
        <span data-tone="threshold">through origin</span>
      </p>
      <div className="table-scroll" tabIndex={0}>
        <table>
          <thead>
            <tr>
              <th>Estimator</th>
              <th>Slope (ticks per {drivers[driver][1]})</th>
              <th>Intercept (ticks)</th>
              <th>In-sample RSS</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>All bars, intercept</td>
              <td>{format(line?.b)}</td>
              <td>{format(line?.a)}</td>
              <td>{format(line && rss(seen, line.a, line.b))}</td>
            </tr>
            <tr>
              <td>All bars, through origin</td>
              <td>{format(origin)}</td>
              <td>0 (imposed)</td>
              <td>{format(origin === null ? null : rss(seen, 0, origin))}</td>
            </tr>
            <tr>
              <td>Last {window} bars, intercept</td>
              <td>{format(fit?.rolling)}</td>
              <td>not shown</td>
              <td>different sample</td>
            </tr>
            <tr>
              <td>Recursive, through origin</td>
              <td>{format(fit?.recursive)}</td>
              <td>0 (imposed)</td>
              <td>different weights</td>
            </tr>
          </tbody>
        </table>
      </div>
      <Lines
        label="Slope estimates after each bar"
        cursor={last >= 0 ? cursor : undefined}
        series={[
          {
            name: "all bars",
            values: fits.map((f) => f.intercept?.b ?? null),
            tone: "statistic",
          },
          {
            name: "rolling",
            values: fits.map((f) => f.rolling),
            tone: "threshold",
          },
          {
            name: "recursive",
            values: fits.map((f) => f.recursive),
            tone: "venue-b",
          },
        ]}
      />
    </figure>
  );
}
