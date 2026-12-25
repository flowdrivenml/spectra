"use client";
import { useMemo, useState } from "react";
import { tape } from "@/data/synthetic";
import { fixedClock, imbalanceClock, type Clock } from "@/lib/sampling";

const trades = tape(360);
const clocks: Record<
  Clock,
  { label: string; min: number; max: number; start: number; unit: string }
> = {
  time: { label: "Time", min: 2000, max: 30000, start: 10000, unit: "ms" },
  tick: { label: "Tick", min: 5, max: 80, start: 30, unit: "trades" },
  volume: { label: "Volume", min: 30, max: 600, start: 150, unit: "units" },
  dollar: {
    label: "Dollar",
    min: 30000,
    max: 600000,
    start: 150000,
    unit: "price × units",
  },
  imbalance: {
    label: "Tick imbalance",
    min: 10,
    max: 120,
    start: 30,
    unit: "initial E[T]",
  },
};
const W = 900,
  H = 220,
  pad = 8;

export function SamplingDemo({ initial = "tick" }: { initial?: Clock }) {
  const [clock, setClock] = useState<Clock>(initial);
  const [settings, setSettings] = useState<Partial<Record<Clock, number>>>({});
  const [axis, setAxis] = useState<"events" | "time">("time");
  const [cursor, setCursor] = useState(trades.length - 1);
  const config = clocks[clock];
  const threshold = settings[clock] ?? config.start;
  const steps = useMemo(
    () =>
      clock === "imbalance"
        ? imbalanceClock(trades, {
            halfLifeBars: 5,
            halfLifeTicks: 60,
            initialTicks: threshold,
            initialMean: 0.25,
            minTicks: 3,
          })
        : fixedClock(trades, clock, threshold),
    [clock, threshold],
  );
  const low = Math.min(...trades.map((t) => t.price));
  const high = Math.max(...trades.map((t) => t.price));
  const end = trades[trades.length - 1].t;
  const x = (i: number) =>
    pad +
    (W - 2 * pad) *
      (axis === "events" ? i / (trades.length - 1) : trades[i].t / end);
  const y = (price: number) =>
    H - pad - ((price - low) / (high - low)) * (H - 2 * pad);
  const closes = steps.flatMap((s, i) => (s.closes && i <= cursor ? [i] : []));
  const sizes = closes.map((i, n) => i - (n ? closes[n - 1] : -1));
  const step = steps[cursor];
  return (
    <figure className="demo not-prose" aria-label="Sampling demonstration">
      <figcaption>
        <strong>Where each clock cuts the same tape</strong>
        <span className="illustrative">Illustrative synthetic data</span>
      </figcaption>
      <div className="body">
        <div className="controls">
          {(Object.keys(clocks) as Clock[]).map((key) => (
            <button
              type="button"
              key={key}
              aria-pressed={clock === key}
              onClick={() => setClock(key)}
            >
              {clocks[key].label}
            </button>
          ))}
        </div>
        <div className="controls">
          <label>
            Threshold: {threshold.toLocaleString("en-US")} {config.unit}
            <input
              type="range"
              aria-label="Threshold"
              min={config.min}
              max={config.max}
              step={clock === "time" || clock === "dollar" ? 1000 : 1}
              value={threshold}
              onChange={(e) =>
                setSettings({ ...settings, [clock]: Number(e.target.value) })
              }
            />
          </label>
          <label>
            Inspect trade {cursor + 1} of {trades.length}
            <input
              type="range"
              aria-label="Inspected trade"
              min={0}
              max={trades.length - 1}
              value={cursor}
              onChange={(e) => setCursor(Number(e.target.value))}
            />
          </label>
          <label>
            Horizontal axis
            <select
              value={axis}
              onChange={(e) => setAxis(e.target.value as "events" | "time")}
            >
              <option value="time">Physical time</option>
              <option value="events">Trade number</option>
            </select>
          </label>
        </div>
        <div className="scroll">
          <svg
            viewBox={`0 0 ${W} ${H}`}
            role="img"
            aria-label={`Trade price with ${closes.length} closed bars`}
          >
            {closes.map((i) => (
              <line
                key={i}
                x1={x(i)}
                x2={x(i)}
                y1={0}
                y2={H}
                stroke="var(--gold)"
                strokeWidth={1}
                opacity={0.65}
              />
            ))}
            <polyline
              fill="none"
              stroke="var(--cyan)"
              strokeWidth={1.6}
              points={trades
                .slice(0, cursor + 1)
                .map((t, i) => x(i) + "," + y(t.price))
                .join(" ")}
            />
            <circle
              cx={x(cursor)}
              cy={y(trades[cursor].price)}
              r={4}
              fill="var(--coral)"
            />
          </svg>
        </div>
        <dl className="stats" aria-live="polite">
          <div>
            <dt>Closed bars</dt>
            <dd data-testid="bars">{closes.length}</dd>
          </div>
          <div>
            <dt>Trades per bar, min to max</dt>
            <dd>
              {sizes.length
                ? Math.min(...sizes) + " to " + Math.max(...sizes)
                : "none"}
            </dd>
          </div>
          <div>
            <dt>
              {clock === "imbalance" ? "θ at this trade" : "Accumulated value"}
            </dt>
            <dd>{Math.round(step.value).toLocaleString("en-US")}</dd>
          </div>
          <div>
            <dt>Threshold in force</dt>
            <dd>{Number(step.threshold.toFixed(2)).toLocaleString("en-US")}</dd>
          </div>
          <div>
            <dt>This trade closes a bar</dt>
            <dd>{step.closes ? "yes" : "no"}</dd>
          </div>
        </dl>
        {clock === "time" && (
          <p className="takeaway">
            A time bar is only known to be complete once a later event or clock
            tick arrives, so its availability time differs from its last trade.
            Intervals without trades emit no bar here.
          </p>
        )}
      </div>
    </figure>
  );
}
