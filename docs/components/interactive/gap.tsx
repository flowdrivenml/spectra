"use client";
import { useState } from "react";
import { contributions, gapExample } from "@/lib/gap";

export function GapTimeline() {
  const [aware, setAware] = useState(false);
  const values = contributions(gapExample, aware);
  const total = values.reduce((a, b) => a + b, 0);
  return (
    <figure className="gap not-prose" aria-label="Order flow across a feed gap">
      <figcaption>
        <strong>One outage, two answers (illustrative quotes)</strong>
      </figcaption>
      <label>
        <input
          type="checkbox"
          checked={aware}
          onChange={(e) => setAware(e.target.checked)}
        />
        Treat recovery as a new segment
      </label>
      <table>
        <thead>
          <tr>
            <th>Time</th>
            <th>Bid × size</th>
            <th>Ask × size</th>
            <th>Segment</th>
            <th>OFI contribution</th>
          </tr>
        </thead>
        <tbody>
          {gapExample.map((q, i) => {
            const after = i > 0 && gapExample[i - 1].segment !== q.segment;
            return [
              after && (
                <tr className="outage" key="outage">
                  <td colSpan={5}>
                    Feed interrupted. The book is rebuilt from a new snapshot.
                  </td>
                </tr>
              ),
              <tr key={q.time} data-boundary={after}>
                <td>{q.time}</td>
                <td>
                  {q.bid} × {q.bidSize}
                </td>
                <td>
                  {q.ask} × {q.askSize}
                </td>
                <td>{q.segment}</td>
                <td>{values[i] > 0 ? "+" + values[i] : values[i]}</td>
              </tr>,
            ];
          })}
        </tbody>
      </table>
      <p aria-live="polite">
        Sum over the window: <strong data-testid="gap-total">{total}</strong>.{" "}
        {aware
          ? "Only changes observed between consecutive quotes are counted."
          : "The first quote after recovery is compared with a book from before the outage, and the whole move is booked as order flow."}
      </p>
    </figure>
  );
}
