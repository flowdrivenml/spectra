"use client";
import { useState } from "react";
import { compareBooks, type BookInput } from "@/lib/benchmark/systems";
import { short, Slider } from "./controls";

const colors = {
  btree: "cyan",
  dense: "gold",
  paged: "lavender",
  vector: "coral",
};
const dashes = { btree: "", dense: "7 3", paged: "2 3", vector: "10 3 2 3" };
const W = 640,
  H = 250,
  left = 56,
  bottom = 34;
const densities = Array.from(
  { length: 41 },
  (_, i) => 10 ** (-3 + (3 * i) / 40),
);

export function OrderBookComparison() {
  const [levels, setLevels] = useState(9); // 2^9
  const [density, setDensity] = useState(-10); // 10^(-1.0)
  const [ratio, setRatio] = useState(10); // 10^1.0
  const [movement, setMovement] = useState(30); // 10^3.0
  const [budget, setBudget] = useState(10); // 2^10 KiB
  const [depth, setDepth] = useState(10);
  const [edgeRescan, setEdgeRescan] = useState(false);
  const input: BookInput = {
    levels: 2 ** levels,
    density: 10 ** (density / 10),
    updatesPerRead: 10 ** (ratio / 10),
    movement: Math.round(10 ** (movement / 10)),
    budgetKib: 2 ** budget,
    depth,
    edgeRescan,
  };
  const rows = compareBooks(input);
  const sweep = densities.map((d) => compareBooks({ ...input, density: d }));
  const values = sweep.flatMap((s) => s.map((r) => r.cycle));
  const lo = Math.floor(Math.log10(Math.min(...values)));
  const hi = Math.ceil(Math.log10(Math.max(...values)));
  const x = (d: number) => left + ((Math.log10(d) + 3) / 3) * (W - left - 10);
  const y = (v: number) =>
    H - bottom - ((Math.log10(v) - lo) / (hi - lo || 1)) * (H - bottom - 12);
  const usable = rows.filter((r) => r.fits && r.coverage === 1);
  const best = usable.length
    ? usable.reduce((a, b) => (b.cycle < a.cycle ? b : a))
    : null;
  return (
    <figure
      className="demo not-prose sys"
      aria-label="Order book representation comparison"
    >
      <figcaption>
        <strong>Order book representations under changing conditions</strong>
        <span className="illustrative">Analytical estimate · not measured</span>
      </figcaption>
      <div className="body">
        <div className="controls">
          <Slider
            label="Levels per side"
            value={levels}
            show={short(input.levels)}
            min={3}
            max={14}
            onChange={setLevels}
          />
          <Slider
            label="Tick density"
            value={density}
            show={`${Number((input.density * 100).toPrecision(2))}%`}
            min={-30}
            max={0}
            onChange={setDensity}
          />
          <Slider
            label="Updates per read"
            value={ratio}
            show={short(input.updatesPerRead)}
            min={-10}
            max={30}
            onChange={setRatio}
          />
          <Slider
            label="Price movement"
            value={movement}
            show={`${short(input.movement)} ticks`}
            min={10}
            max={60}
            onChange={setMovement}
          />
          <Slider
            label="Memory budget"
            value={budget}
            show={`${short(input.budgetKib)} KiB`}
            min={4}
            max={16}
            onChange={setBudget}
          />
          <Slider
            label="Requested depth"
            value={depth}
            show={String(depth)}
            min={1}
            max={200}
            onChange={setDepth}
          />
          <label className="inline">
            <input
              type="checkbox"
              checked={edgeRescan}
              onChange={(e) => setEdgeRescan(e.target.checked)}
            />
            Dense ladder rescans from the band edge
          </label>
        </div>
        <div className="scroll" tabIndex={0}>
          <table>
            <thead>
              <tr>
                <th>Representation</th>
                <th>Per update</th>
                <th>Per read</th>
                <th>Per cycle</th>
                <th>Snapshot</th>
                <th>Memory</th>
                <th>Price range held</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.key} data-current={r.key === best?.key}>
                  <td
                    style={{ borderLeft: `3px solid var(--${colors[r.key]})` }}
                  >
                    {r.name}
                  </td>
                  <td>{short(r.update)}</td>
                  <td>{short(r.read)}</td>
                  <td>{short(r.cycle)}</td>
                  <td>{short(r.snapshot)}</td>
                  <td data-testid={"memory-" + r.key}>
                    {short(r.bytes / 1024)} KiB{r.fits ? "" : " · over budget"}
                  </td>
                  <td data-testid={"coverage-" + r.key}>
                    {r.coverage === 1
                      ? "all"
                      : `${(r.coverage * 100).toFixed(1)}% · out of range`}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p role="status">
          {best
            ? `Lowest estimated cost among those that fit and hold the whole range: ${best.name}.`
            : "No representation both fits the budget and holds the whole range."}
        </p>
        <div className="scroll" tabIndex={0}>
          <svg
            viewBox={`0 0 ${W} ${H}`}
            role="img"
            aria-label="Estimated cost per cycle against tick density, logarithmic axes"
          >
            {Array.from({ length: hi - lo + 1 }, (_, i) => 10 ** (lo + i)).map(
              (v) => (
                <g key={v}>
                  <line
                    x1={left}
                    x2={W - 10}
                    y1={y(v)}
                    y2={y(v)}
                    stroke="var(--line)"
                  />
                  <text x={left - 6} y={y(v) + 4} textAnchor="end">
                    {short(v)}
                  </text>
                </g>
              ),
            )}
            {[0.001, 0.01, 0.1, 1].map((d) => (
              <text
                key={d}
                x={x(d)}
                y={H - bottom + 14}
                textAnchor={d === 1 ? "end" : "middle"}
              >
                {d * 100}%
              </text>
            ))}
            <text x={(W + left) / 2} y={H - 4} textAnchor="middle">
              tick density
            </text>
            {rows.map((r, i) => (
              <polyline
                key={r.key}
                fill="none"
                stroke={`var(--${colors[r.key]})`}
                strokeWidth={2}
                strokeDasharray={dashes[r.key]}
                points={densities
                  .map((d, j) => `${x(d)},${y(sweep[j][i].cycle)}`)
                  .join(" ")}
              >
                <title>{r.name}</title>
              </polyline>
            ))}
            <line
              x1={x(input.density)}
              x2={x(input.density)}
              y1={8}
              y2={H - bottom}
              stroke="var(--quiet)"
              strokeDasharray="2 2"
            />
          </svg>
        </div>
        <ul className="sys-legend">
          {rows.map((r) => (
            <li key={r.key}>
              <svg width="34" height="8" aria-hidden="true">
                <line
                  x1="0"
                  x2="34"
                  y1="4"
                  y2="4"
                  stroke={`var(--${colors[r.key]})`}
                  strokeWidth="3"
                  strokeDasharray={dashes[r.key]}
                />
              </svg>
              {r.name}
            </li>
          ))}
        </ul>
        <p className="takeaway">
          Units are weighted cache-line touches: one for a random access, a
          quarter for a following sequential line. A cycle is the chosen number
          of updates and one read. The chart ignores whether a line fits the
          budget or holds the price range; read it with the table.
        </p>
      </div>
    </figure>
  );
}
