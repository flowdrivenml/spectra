"use client";
import { useEffect, useState } from "react";
import { replay, session, type Event } from "@/lib/replay";

const events = session(400);
const first = 12;

const describe = (e: Event) =>
  e.kind === "trade"
    ? `${e.side > 0 ? "Buy" : "Sell"} trade, ${e.size} at ${e.price}`
    : `${e.side === "bid" ? "Bid" : "Ask"} level ${e.price} ${e.size ? "set to " + e.size : "removed"}`;

export function ReplayDemo() {
  const [position, setPosition] = useState(first);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(8);
  useEffect(() => {
    if (!playing) return;
    const timer = setInterval(
      () => setPosition((p) => Math.min(events.length, p + 1)),
      1000 / speed,
    );
    return () => clearInterval(timer);
  }, [playing, speed]);
  useEffect(() => {
    if (position === events.length) setPlaying(false);
  }, [position]);
  const state = replay(events, position);
  const asks = [...state.asks].sort((a, b) => a[0] - b[0]).slice(0, 6);
  const bids = [...state.bids].sort((a, b) => b[0] - a[0]).slice(0, 6);
  const max = Math.max(...[...asks, ...bids].map(([, size]) => size), 1);
  const last = events[position - 1];
  const level = ([price, size]: [number, number], color: string) => (
    <div className="depth-bar" key={color + price}>
      <span>{price}</span>
      <i style={{ width: (size / max) * 100 + "%", background: color }} />
      <span>{size}</span>
    </div>
  );
  return (
    <figure className="demo not-prose" aria-label="Market replay concept">
      <figcaption>
        <strong>Market replay concept</strong>
        <span className="illustrative">Invented events, not a recording</span>
      </figcaption>
      <div className="body">
        <div className="controls">
          <button
            type="button"
            onClick={() => {
              if (!playing && position === events.length) setPosition(first);
              setPlaying(!playing);
            }}
          >
            {playing ? "Pause" : "Play"}
          </button>
          <button
            type="button"
            disabled={position <= first}
            onClick={() => setPosition(position - 1)}
          >
            Step back
          </button>
          <button
            type="button"
            disabled={position >= events.length}
            onClick={() => setPosition(position + 1)}
          >
            Step forward
          </button>
          <label className="inline">
            Speed
            <select
              value={speed}
              onChange={(e) => setSpeed(Number(e.target.value))}
            >
              {[2, 8, 25].map((s) => (
                <option key={s} value={s}>
                  {s} events/s
                </option>
              ))}
            </select>
          </label>
          <label>
            Seek
            <input
              type="range"
              aria-label="Seek"
              min={first}
              max={events.length}
              value={position}
              onChange={(e) => setPosition(Number(e.target.value))}
            />
          </label>
        </div>
        <p>
          Event <strong data-testid="position">{position}</strong> of{" "}
          {events.length} · t = {(last.t / 1000).toFixed(2)} s ·{" "}
          {describe(last)}
        </p>
        <div className="replay-grid">
          <div aria-label="Order book ladder">
            {[...asks].reverse().map((l) => level(l, "var(--coral)"))}
            <hr />
            {bids.map((l) => level(l, "var(--mint)"))}
          </div>
          <div className="scroll">
            <table>
              <thead>
                <tr>
                  <th>Recent trades</th>
                  <th>Price</th>
                  <th>Size</th>
                </tr>
              </thead>
              <tbody>
                {state.trades
                  .slice(-8)
                  .reverse()
                  .map((trade, i) => (
                    <tr key={i}>
                      <td>{trade.side > 0 ? "Buy" : "Sell"}</td>
                      <td>{trade.price}</td>
                      <td>{trade.size}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </div>
        <dl className="stats">
          <div>
            <dt>Best bid / ask</dt>
            <dd>
              {state.quote?.bid} / {state.quote?.ask}
            </dd>
          </div>
          <div>
            <dt>Cumulative OFI</dt>
            <dd>{state.ofi}</dd>
          </div>
          <div>
            <dt>Trades seen</dt>
            <dd>{state.trades.length}</dd>
          </div>
        </dl>
      </div>
    </figure>
  );
}
