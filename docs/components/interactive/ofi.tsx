"use client";
import { useState } from "react";
import { contributions, gapExample, type Touch } from "@/lib/gap";

const initial: Touch[] = gapExample;
const fields = [
  ["bid", "Bid"],
  ["bidSize", "Bid size"],
  ["ask", "Ask"],
  ["askSize", "Ask size"],
] as const;

export function OfiStepper() {
  const [quotes, setQuotes] = useState(initial);
  const [gapAt, setGapAt] = useState(3);
  const marked = quotes.map((q, i) => ({
    ...q,
    segment: gapAt && i >= gapAt ? 1 : 0,
  }));
  const corrected = contributions(marked, true);
  const contaminated = contributions(marked, false);
  const sum = (v: number[]) => v.reduce((a, b) => a + b, 0);
  let running = 0;
  return (
    <figure className="demo not-prose" aria-label="OFI worked example">
      <figcaption>
        <strong>Edit the quotes and watch each contribution</strong>
        <span className="illustrative">Illustrative quotes</span>
      </figcaption>
      <div className="body">
        <div className="controls">
          <label className="inline">
            Feed interruption before quote
            <select
              value={gapAt}
              onChange={(e) => setGapAt(Number(e.target.value))}
            >
              <option value={0}>none</option>
              {quotes.slice(1).map((_, i) => (
                <option key={i} value={i + 1}>
                  {i + 1}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            onClick={() => {
              setQuotes(initial);
              setGapAt(3);
            }}
          >
            Reset
          </button>
        </div>
        <div className="scroll">
          <table className="ofi-edit">
            <thead>
              <tr>
                <th>n</th>
                {fields.map(([key, name]) => (
                  <th key={key}>{name}</th>
                ))}
                <th>eₙ with boundary</th>
                <th>eₙ without</th>
                <th>Cumulative</th>
              </tr>
            </thead>
            <tbody>
              {marked.map((q, i) => {
                running += corrected[i];
                return (
                  <tr key={i} data-current={gapAt > 0 && i === gapAt}>
                    <td>{i}</td>
                    {fields.map(([key, name]) => (
                      <td key={key}>
                        <input
                          type="number"
                          aria-label={`${name} of quote ${i}`}
                          value={q[key]}
                          onChange={(e) =>
                            setQuotes(
                              quotes.map((old, n) =>
                                n === i
                                  ? { ...old, [key]: Number(e.target.value) }
                                  : old,
                              ),
                            )
                          }
                        />
                      </td>
                    ))}
                    <td>{corrected[i]}</td>
                    <td>{contaminated[i]}</td>
                    <td>{running}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p aria-live="polite">
          OFI with a recovery boundary:{" "}
          <strong data-testid="ofi-corrected">{sum(corrected)}</strong>.
          Comparing across the interruption instead:{" "}
          <strong data-testid="ofi-contaminated">{sum(contaminated)}</strong>.
          {quotes.some((q) => q.bid >= q.ask) &&
            " One of these quotes is crossed, which a valid book would not show."}
        </p>
      </div>
    </figure>
  );
}
