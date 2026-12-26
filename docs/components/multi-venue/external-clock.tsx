"use client";
import { useState } from "react";
import {
  externalClock,
  externalExample,
  quote,
  type Fill,
  type MvEvent,
} from "@/lib/multi-venue";
import { describeEvent } from "./rule";

const show = (v: number | null) => (v === null ? "null" : String(v));
const added = quote(450, "Bybit", 101.5);

export function ExternalClockDemo() {
  const [threshold, setThreshold] = useState(1000);
  const [fill, setFill] = useState<Fill>("null");
  const [withQuote, setWithQuote] = useState(false);
  const [at, setAt] = useState(6);
  const events: MvEvent[] = [...externalExample];
  if (withQuote) events.splice(4, 0, added);
  const seen = events.slice(0, at);
  const { rows, pending } = externalClock(seen, {
    sources: ["Binance", "OKX"],
    target: "Bybit",
    threshold,
    fill,
  });
  const closes = new Set(rows.map((r) => r.boundary));
  return (
    <figure className="lab not-prose" aria-label="External sampling clock">
      <figcaption>
        <strong>Binance and OKX close the bars, Bybit is observed</strong>
        <span className="illustrative">Illustrative synthetic data</span>
      </figcaption>
      <div className="lab-controls">
        <label>
          Clock threshold (USDT)
          <select
            value={threshold}
            onChange={(e) => setThreshold(Number(e.target.value))}
          >
            {[500, 1000, 1500, 2000].map((v) => (
              <option key={v}>{v}</option>
            ))}
          </select>
        </label>
        <label>
          Empty interval policy
          <select
            value={fill}
            onChange={(e) => setFill(e.target.value as Fill)}
          >
            <option value="null">Null OHLC, zero volume</option>
            <option value="carry">Carry last trade forward</option>
            <option value="quote">Quote-derived mid</option>
          </select>
        </label>
        <label>
          <span>Added Bybit quote 101.5 before event 5</span>
          <input
            type="checkbox"
            checked={withQuote}
            onChange={(e) => setWithQuote(e.target.checked)}
          />
        </label>
        <label className="lab-scrub">
          Events received: {Math.min(at, events.length)}
          <input
            type="range"
            min={1}
            max={events.length}
            value={Math.min(at, events.length)}
            onChange={(e) => setAt(Number(e.target.value))}
          />
        </label>
      </div>
      <div className="table-scroll" tabIndex={0}>
        <table className="worked">
          <thead>
            <tr>
              <th>t (ms)</th>
              <th>Event</th>
              <th>Role</th>
              <th>Clock effect</th>
            </tr>
          </thead>
          <tbody>
            {seen.map((e, i) => (
              <tr key={i} data-closes={closes.has(i)}>
                <td>{e.t}</td>
                <td>{describeEvent(e)}</td>
                <td>{e.venue === "Bybit" ? "target" : "clock source"}</td>
                <td>
                  {closes.has(i)
                    ? "closes a bar"
                    : e.kind === "trade" && e.venue !== "Bybit"
                      ? `+${e.price * e.qty}`
                      : "none"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <h4>Completed rows</h4>
      <div className="table-scroll" tabIndex={0}>
        <table data-testid="external-rows">
          <thead>
            <tr>
              <th>Bar</th>
              <th>Available</th>
              <th>Open</th>
              <th>High</th>
              <th>Low</th>
              <th>Close</th>
              <th>Volume</th>
              <th>Empty</th>
              <th>Filled</th>
              <th>Last trade</th>
              <th>Age (ms)</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                <td>{r.id + 1}</td>
                <td>{r.availableTime}</td>
                <td>{show(r.open)}</td>
                <td>{show(r.high)}</td>
                <td>{show(r.low)}</td>
                <td>{show(r.close)}</td>
                <td>{r.volume}</td>
                <td>{r.empty ? "yes" : "no"}</td>
                <td>{r.filled ? "yes" : "no"}</td>
                <td>{show(r.lastPrice)}</td>
                <td>{show(r.lastPriceAgeMs)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p aria-live="polite">
        Unfinished bar, never emitted: clock {pending.clock} of {threshold},
        Bybit volume {pending.volume}.
      </p>
    </figure>
  );
}
