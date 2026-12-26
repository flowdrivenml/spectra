"use client";
import { useEffect, useMemo, useState } from "react";
import { stream } from "@/data/market";
import { cumulativeOfi, type BookEvent } from "@/lib/replay";
import { operator, operators, defaults, run } from "@/lib/sampling";
import { PriceChart, StatisticChart, W, scale } from "../sampling/charts";

const events = stream("gap");
const flow = cumulativeOfi(events);
const flowSteps = flow.map((value, seq) => ({ seq, value, threshold: null }));
const first = 12;
const span = 160;

/** Displayed size by price over time: the recent history of the book. */
function DepthHistory({ view }: { view: Parameters<typeof scale>[0] }) {
  const H = 150;
  const x = scale(view);
  const books: { i: number; book: BookEvent }[] = [];
  for (let i = view.start; i <= view.cursor; i++) {
    const e = events[i];
    if (e.kind === "book") books.push({ i, book: e });
  }
  const prices = books.flatMap(({ book }) =>
    [...book.bids, ...book.asks].map(([p]) => p),
  );
  const low = Math.min(...prices);
  const height = (H - 4) / (Math.max(...prices) - low + 1);
  const width = (W - 54) / span;
  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      role="img"
      aria-label="Displayed depth by price up to the current event"
    >
      {books.map(({ i, book }) =>
        (["bids", "asks"] as const).map((side) =>
          book[side].map(([price, size]) => (
            <rect
              key={`${i} ${side} ${price}`}
              x={x(i)}
              width={width * 2.5}
              y={H - (price - low + 1) * height}
              height={height}
              fill={side === "bids" ? "var(--mint)" : "var(--coral)"}
              opacity={Math.min(0.12 + size / 40, 0.95)}
            />
          )),
        ),
      )}
    </svg>
  );
}

export function ReplayDemo() {
  const [position, setPosition] = useState(first);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(8);
  const [clock, setClock] = useState("tick");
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

  const sampled = useMemo(() => {
    const op = operator(clock);
    return run(op, events, defaults(op));
  }, [clock]);
  const cursor = position - 1;
  const start = Math.max(0, position - span);
  const view = { events, start, cursor, span, axis: "events" as const };
  const seen = events.slice(0, position);
  const lastGap = seen.map((e) => e.kind).lastIndexOf("gap");
  const book = seen
    .slice(lastGap + 1)
    .reverse()
    .find((e): e is BookEvent => e.kind === "book");
  const trades = seen.flatMap((e) => (e.kind === "trade" ? [e] : []));
  const bars = sampled.bars.filter((b) => b.triggerSeq <= cursor);
  const max = Math.max(
    1,
    ...(book ? [...book.bids, ...book.asks].map(([, s]) => s) : []),
  );
  const level = ([price, size]: [number, number], color: string) => (
    <div className="depth-bar" key={color + price}>
      <span>{price}</span>
      <i style={{ width: (size / max) * 100 + "%", background: color }} />
      <span>{size}</span>
    </div>
  );
  const event = events[cursor];
  return (
    <figure className="lab not-prose" aria-label="Market replay concept">
      <figcaption>
        <strong>Market replay concept</strong>
        <span className="illustrative">Invented events, not a recording</span>
      </figcaption>
      <div className="lab-playback">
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
        <label>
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
          Sampling boundaries
          <select value={clock} onChange={(e) => setClock(e.target.value)}>
            {operators.map((o) => (
              <option key={o.id} value={o.id}>
                {o.name}
              </option>
            ))}
          </select>
        </label>
        <label className="lab-scrub">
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
        {events.length} · t = {(event.t / 1000).toFixed(2)} s · cumulative OFI{" "}
        <strong>{flow[cursor]}</strong> · {bars.length} bars closed
      </p>
      <PriceChart
        view={view}
        bars={sampled.bars}
        onPick={(i) => setPosition(Math.max(first, i + 1))}
      />
      <p>Displayed depth history</p>
      <DepthHistory view={view} />
      <p>Cumulative order flow imbalance</p>
      <StatisticChart
        view={view}
        steps={flowSteps}
        bars={sampled.bars}
        label="Cumulative OFI"
      />
      <div className="lab-panels">
        <section aria-label="Order book ladder">
          <h4>Order book</h4>
          {book ? (
            <>
              {[...book.asks].reverse().map((l) => level(l, "var(--coral)"))}
              <hr />
              {book.bids.map((l) => level(l, "var(--mint)"))}
            </>
          ) : (
            <p>No valid book: waiting for a snapshot after the gap.</p>
          )}
        </section>
        <section>
          <h4>Executed trades</h4>
          <table>
            <thead>
              <tr>
                <th>Side</th>
                <th>Price</th>
                <th>Size</th>
              </tr>
            </thead>
            <tbody>
              {trades
                .slice(-9)
                .reverse()
                .map((t, i) => (
                  <tr key={i}>
                    <td>{t.side > 0 ? "Buy" : "Sell"}</td>
                    <td>{t.price}</td>
                    <td>{t.qty}</td>
                  </tr>
                ))}
            </tbody>
          </table>
        </section>
      </div>
    </figure>
  );
}
