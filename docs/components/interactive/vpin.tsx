"use client";
import { useState } from "react";
import { tape } from "@/data/synthetic";
import { volumeBuckets } from "@/lib/flow";

const trades = tape(240, 11);

export function VpinBuckets() {
  const [size, setSize] = useState(60);
  const [window, setWindow] = useState(10);
  const [seen, setSeen] = useState(trades.length);
  const { full, open } = volumeBuckets(trades.slice(0, seen), size);
  const imbalance = full.map((b) => Math.abs(b.buy - b.sell) / size);
  const series = imbalance.map((_, i) =>
    i + 1 < window
      ? undefined
      : imbalance.slice(i + 1 - window, i + 1).reduce((a, b) => a + b, 0) /
        window,
  );
  const latest = series.at(-1);
  // The same prefix, bucketed with a size derived from the whole session.
  const total = trades.reduce((sum, t) => sum + t.qty, 0);
  const W = 900,
    H = 160;
  const step = W / Math.max(1, full.length);
  return (
    <figure className="demo not-prose" aria-label="VPIN volume buckets">
      <figcaption>
        <strong>Volume buckets and the rolling estimate</strong>
        <span className="illustrative">Illustrative synthetic data</span>
      </figcaption>
      <div className="body">
        <div className="controls">
          <label>
            Bucket volume V: {size}
            <input
              type="range"
              aria-label="Bucket volume"
              min={20}
              max={200}
              value={size}
              onChange={(e) => setSize(Number(e.target.value))}
            />
          </label>
          <label>
            Window n: {window} buckets
            <input
              type="range"
              aria-label="Window buckets"
              min={2}
              max={50}
              value={window}
              onChange={(e) => setWindow(Number(e.target.value))}
            />
          </label>
          <label>
            Trades observed: {seen}
            <input
              type="range"
              aria-label="Trades observed"
              min={1}
              max={trades.length}
              value={seen}
              onChange={(e) => setSeen(Number(e.target.value))}
            />
          </label>
        </div>
        <div className="scroll">
          <svg
            viewBox={`0 0 ${W} ${H}`}
            role="img"
            aria-label={`${full.length} completed volume buckets`}
          >
            {full.map((b, i) => (
              <g key={i}>
                <rect
                  x={i * step}
                  y={H - (b.buy / size) * H}
                  width={Math.max(1, step - 1)}
                  height={(b.buy / size) * H}
                  fill="var(--mint)"
                  opacity={0.45}
                />
                <rect
                  x={i * step}
                  y={0}
                  width={Math.max(1, step - 1)}
                  height={(b.sell / size) * H}
                  fill="var(--coral)"
                  opacity={0.45}
                />
              </g>
            ))}
            <polyline
              fill="none"
              stroke="var(--heading)"
              strokeWidth={2}
              points={series
                .flatMap((v, i) =>
                  v === undefined ? [] : [(i + 0.5) * step + "," + H * (1 - v)],
                )
                .join(" ")}
            />
          </svg>
        </div>
        <dl className="stats" aria-live="polite">
          <div>
            <dt>Completed buckets</dt>
            <dd>{full.length}</dd>
          </div>
          <div>
            <dt>Open bucket filled</dt>
            <dd>
              {open.buy + open.sell} / {size}
            </dd>
          </div>
          <div>
            <dt>VPIN</dt>
            <dd data-testid="vpin">
              {latest === undefined ? "warming up" : latest.toFixed(3)}
            </dd>
          </div>
          <div>
            <dt>V if set from the whole session (total / 50)</dt>
            <dd>{Math.round(total / 50)}</dd>
          </div>
        </dl>
        <p className="takeaway">
          Green is buy volume, red sell volume, and the line is VPIN. The last
          figure uses trades that have not happened yet at earlier positions of
          the slider, which is why it cannot be used for decisions.
        </p>
      </div>
    </figure>
  );
}
