"use client";
import { useState } from "react";
import { stages, type Counts } from "@/lib/sweep";

const fields: [keyof Counts, string, number][] = [
  ["halfLives", "EWMA half-lives", 50],
  ["thresholds", "Imbalance thresholds", 40],
  ["horizons", "Prediction horizons", 20],
  ["liquidity", "Liquidity thresholds", 20],
];
const format = (n: number) => n.toLocaleString("en-US");

export function SweepExplorer() {
  const [counts, setCounts] = useState<Counts>({
    halfLives: 20,
    thresholds: 10,
    horizons: 10,
    liquidity: 5,
  });
  const { total, rows } = stages(counts);
  const distinct = rows.reduce((sum, row) => sum + row.distinct, 0);
  // Without reuse, every combination repeats every stage.
  const repeated = total * rows.length;
  return (
    <figure className="demo not-prose" aria-label="Parameter sweep explorer">
      <figcaption>
        <strong>Parameter sweep: combinations and distinct work</strong>
        <span className="illustrative">Analytical counts</span>
      </figcaption>
      <div className="body">
        <div className="controls">
          {fields.map(([key, label, max]) => (
            <label key={key}>
              {label}: {counts[key]}
              <input
                type="range"
                min={1}
                max={max}
                value={counts[key]}
                aria-label={label}
                onChange={(e) =>
                  setCounts({ ...counts, [key]: Number(e.target.value) })
                }
              />
            </label>
          ))}
        </div>
        <dl className="stats" aria-live="polite">
          <div>
            <dt>Parameter combinations</dt>
            <dd data-testid="combinations">{format(total)}</dd>
          </div>
          <div>
            <dt>Stage evaluations without reuse</dt>
            <dd>{format(repeated)}</dd>
          </div>
          <div>
            <dt>Distinct stage evaluations</dt>
            <dd data-testid="distinct">{format(distinct)}</dd>
          </div>
          <div>
            <dt>Reusable</dt>
            <dd>{((1 - distinct / repeated) * 100).toFixed(1)}%</dd>
          </div>
        </dl>
        <div className="scroll">
          <table>
            <thead>
              <tr>
                <th>Stage</th>
                <th>Depends on</th>
                <th>Distinct</th>
                <th>Without reuse</th>
                <th>Belongs to</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.name}>
                  <td>{row.name}</td>
                  <td>{row.depends}</td>
                  <td>{format(row.distinct)}</td>
                  <td>{format(total)}</td>
                  <td>{row.owner}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="takeaway">
          Counts follow from the stated dependencies. They are not timings: the
          final combination still runs once per combination, and only a
          benchmark can say how much each stage costs.
        </p>
      </div>
    </figure>
  );
}
