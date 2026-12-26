"use client";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { scenarios, stream, type ScenarioId } from "@/data/market";
import {
  defaults,
  diagnostics,
  operator,
  operators,
  run,
  type MarketEvent,
  type Operator,
  type Params,
} from "@/lib/sampling";
import { basePath } from "@/lib/site.mjs";
import { Candles, Lane, PriceChart, StatisticChart } from "./charts";

type Scenario = ScenarioId | "example";

const format = (v: number | null | undefined, digits = 4) =>
  v === null || v === undefined
    ? "—"
    : Number(v.toFixed(digits)).toLocaleString("en-US");

/** A stream on which the method has something to show. */
const suited = (o: Operator): ScenarioId =>
  o.inputs.includes("two venues")
    ? "divergence"
    : o.id === "spread-recovery" || o.id === "liquidity-cost"
      ? "withdrawal"
      : "mixed";

export function SamplingLab({
  op,
  compare,
}: {
  op?: string;
  compare?: string[];
}) {
  const first = op ?? compare?.[0] ?? "tick";
  const [id, setId] = useState(first);
  const [others, setOthers] = useState<string[]>(compare?.slice(1) ?? []);
  const [scenario, setScenario] = useState<Scenario>(
    op ? "example" : suited(operator(first)),
  );
  const [settings, setSettings] = useState<Record<string, Params>>({});
  const [at, setAt] = useState<number>();
  const [zoom, setZoom] = useState(1);
  const [axis, setAxis] = useState<"events" | "time">("events");
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(8);
  const box = useRef<HTMLElement>(null);
  const label = useId();

  const current = operator(id);
  const events: MarketEvent[] = useMemo(
    () => (scenario === "example" ? current.example.events : stream(scenario)),
    [scenario, current],
  );
  const paramsOf = (o: Operator): Params =>
    settings[o.id] ??
    (scenario === "example" && o.id === id ? o.example.params : defaults(o));
  const methods = [current, ...others.filter((o) => o !== id).map(operator)];
  const results = methods.map((o) => run(o, events, paramsOf(o)));
  const [result] = results;

  const last = events.length - 1;
  const cursor = Math.min(at ?? last, last);
  const span = Math.max(8, Math.round(events.length / zoom));
  const start = Math.max(0, cursor - span + 1);
  const view = { events, start, cursor, span, axis };

  useEffect(() => {
    if (!playing) return;
    const timer = setInterval(
      () => setAt((c) => Math.min((c ?? last) + 1, last)),
      1000 / speed,
    );
    return () => clearInterval(timer);
  }, [playing, speed, last]);
  useEffect(() => {
    if (cursor === last) setPlaying(false);
  }, [cursor, last]);

  const restart = (next: Scenario) => {
    setScenario(next);
    setAt(undefined);
    setPlaying(false);
    setZoom(1);
  };
  const go = (i: number) => {
    setPlaying(false);
    setAt(Math.max(0, Math.min(i, last)));
  };

  const closed = result.bars.filter((b) => b.triggerSeq <= cursor);
  const step = result.steps[cursor];
  const previous = result.steps[cursor - 1];
  const event = events[cursor];
  // State of the unfinished bar, using only events up to the cursor.
  const openFrom = closed.length ? closed[closed.length - 1].lastSeq + 1 : 0;
  const open = events
    .slice(openFrom, cursor + 1)
    .filter((_, i) => result.steps[openFrom + i].include !== false);
  const footprint = new Map<number, [number, number]>();
  for (const e of open)
    if (e.kind === "trade" && e.venue !== "B") {
      const level = footprint.get(e.price) ?? [0, 0];
      if (e.side === 1) level[0] += e.qty;
      if (e.side === -1) level[1] += e.qty;
      footprint.set(e.price, level);
    }
  const book = events
    .slice(0, cursor + 1)
    .reduceRight<MarketEvent | null | undefined>(
      (found, e) =>
        found !== undefined
          ? found
          : e.kind === "gap"
            ? null
            : e.kind === "book" && e.venue !== "B"
              ? e
              : undefined,
      undefined,
    );
  const discarded = (i: number) => {
    let count = 0;
    let lastClose = -1;
    for (let n = 0; n <= cursor; n++) {
      if (results[i].steps[n].closed)
        lastClose = results[i].steps[n].closed!.lastSeq;
      if (events[n].kind === "gap" && lastClose < n - 1) count++;
    }
    return count;
  };

  return (
    <figure
      className="lab not-prose"
      ref={box}
      aria-label="Sampling laboratory"
    >
      <figcaption>
        <strong>
          {compare || others.length
            ? "Sampling comparison"
            : `Demonstration: ${current.name}`}
        </strong>
        <span className="illustrative">Illustrative synthetic data</span>
        <button
          type="button"
          onClick={() =>
            document.fullscreenElement
              ? document.exitFullscreen()
              : box.current?.requestFullscreen?.()
          }
        >
          Full screen
        </button>
      </figcaption>
      <div className="lab-controls">
        <label>
          Method
          <select
            value={id}
            onChange={(e) => {
              setId(e.target.value);
              restart(
                scenario === "example"
                  ? "example"
                  : suited(operator(e.target.value)),
              );
            }}
          >
            {[...new Set(operators.map((o) => o.category))].map((category) => (
              <optgroup key={category} label={category}>
                {operators
                  .filter((o) => o.category === category)
                  .map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.name}
                    </option>
                  ))}
              </optgroup>
            ))}
          </select>
        </label>
        <label>
          Data
          <select
            value={scenario}
            onChange={(e) => restart(e.target.value as Scenario)}
          >
            <option value="example">Worked example</option>
            {Object.entries(scenarios).map(([key, name]) => (
              <option key={key} value={key}>
                {name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Compare with
          <select
            value=""
            onChange={(e) => setOthers([...others, e.target.value])}
          >
            <option value="">Add a method…</option>
            {operators
              .filter((o) => !methods.some((m) => m.id === o.id))
              .map((o) => (
                <option key={o.id} value={o.id}>
                  {o.name}
                </option>
              ))}
          </select>
        </label>
        <label>
          Horizontal axis
          <select
            value={axis}
            onChange={(e) => setAxis(e.target.value as "events" | "time")}
          >
            <option value="events">Event number</option>
            <option value="time">Chronological time</option>
          </select>
        </label>
        <label>
          Zoom ×{zoom}
          <input
            type="range"
            aria-label="Zoom"
            min={1}
            max={8}
            value={zoom}
            onChange={(e) => setZoom(Number(e.target.value))}
          />
        </label>
      </div>
      <details className="lab-settings" open={current.params.length <= 6}>
        <summary>Parameters ({current.params.length})</summary>
        <div className="lab-params">
          {current.params.map((p) => (
            <label key={p.key} title={p.meaning}>
              <span>
                {p.label} <i>{p.symbol}</i> = {paramsOf(current)[p.key]}{" "}
                {p.unit !== "none" && p.unit}
              </span>
              <input
                type="range"
                aria-label={p.label}
                min={p.min}
                max={p.max}
                step={p.step}
                value={paramsOf(current)[p.key]}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    [id]: {
                      ...paramsOf(current),
                      [p.key]: Number(e.target.value),
                    },
                  })
                }
              />
            </label>
          ))}
        </div>
      </details>
      <div className="lab-playback" role="group" aria-label="Playback">
        <button
          type="button"
          onClick={() => {
            if (cursor === last) setAt(0);
            setPlaying(!playing);
          }}
        >
          {playing ? "Pause" : "Play"}
        </button>
        <button type="button" onClick={() => go(cursor - 1)}>
          Step back
        </button>
        <button type="button" onClick={() => go(cursor + 1)}>
          Step forward
        </button>
        <button
          type="button"
          onClick={() => {
            setSettings({});
            restart(scenario);
          }}
        >
          Reset
        </button>
        <label>
          Speed
          <select
            value={speed}
            onChange={(e) => setSpeed(Number(e.target.value))}
          >
            {[2, 8, 24, 60].map((s) => (
              <option key={s} value={s}>
                {s} events/s
              </option>
            ))}
          </select>
        </label>
        <label className="lab-scrub">
          Event {cursor + 1} of {events.length}
          <input
            type="range"
            aria-label="Current event"
            min={0}
            max={last}
            value={cursor}
            onChange={(e) => go(Number(e.target.value))}
          />
        </label>
      </div>
      <div className="lab-charts">
        <PriceChart view={view} bars={result.bars} onPick={go} />
        <p id={label}>{current.statistic} (solid) and threshold (dashed)</p>
        <StatisticChart
          view={view}
          steps={result.steps}
          bars={result.bars}
          label={current.statistic}
        />
        {methods.length > 1 &&
          methods.map((m, i) => (
            <div className="lab-lane" key={m.id}>
              <Lane view={view} bars={results[i].bars} label={m.name} />
              {i > 0 && (
                <button
                  type="button"
                  aria-label={`Remove ${m.name}`}
                  onClick={() => setOthers(others.filter((o) => o !== m.id))}
                >
                  ×
                </button>
              )}
            </div>
          ))}
      </div>
      <div className="lab-panels">
        <section aria-live="polite">
          <h4>Event inspector</h4>
          <dl>
            <dt>Event</dt>
            <dd>
              #{cursor} · t = {event.t} ms ·{" "}
              {event.kind === "trade"
                ? `${event.side === 1 ? "buy" : event.side === -1 ? "sell" : "unknown side"} ${event.qty} @ ${event.price}`
                : event.kind === "book"
                  ? `book ${event.bids[0]?.[0] ?? "—"} / ${event.asks[0]?.[0] ?? "—"}${event.venue === "B" ? " (venue B)" : ""}`
                  : event.kind === "gap"
                    ? "feed gap"
                    : "timer"}
            </dd>
            <dt>Previous statistic</dt>
            <dd>{previous?.closed ? "reset" : format(previous?.value)}</dd>
            <dt>Updated statistic</dt>
            <dd data-testid="statistic">{format(step.value)}</dd>
            <dt>Threshold</dt>
            <dd>{format(step.threshold)}</dd>
            {Object.entries(step.detail ?? {}).map(([k, v]) => [
              <dt key={k}>{k}</dt>,
              <dd key={k + "v"}>{typeof v === "number" ? format(v) : v}</dd>,
            ])}
            <dt>Decision</dt>
            <dd>
              {step.closed
                ? `close bar ${step.closed.id}: ${step.closed.reason}`
                : step.include === false
                  ? "outside any bar"
                  : "keep open"}
            </dd>
          </dl>
        </section>
        <section>
          <h4>Open bar, incomplete</h4>
          <p>
            {open.filter((e) => e.kind === "trade").length} trades from{" "}
            {open.length} events
          </p>
          <table>
            <thead>
              <tr>
                <th>Price</th>
                <th>Buy</th>
                <th>Sell</th>
              </tr>
            </thead>
            <tbody>
              {[...footprint]
                .sort(([a], [b]) => b - a)
                .slice(0, 8)
                .map(([price, [buy, sell]]) => (
                  <tr key={price}>
                    <td>{price}</td>
                    <td>{buy}</td>
                    <td>{sell}</td>
                  </tr>
                ))}
            </tbody>
          </table>
        </section>
        {book?.kind === "book" && (
          <section>
            <h4>Displayed book</h4>
            <table className="ladder">
              <tbody>
                {[...book.asks].reverse().map(([p, s]) => (
                  <tr key={"a" + p} className="ask">
                    <td />
                    <td>{p}</td>
                    <td>{s}</td>
                  </tr>
                ))}
                {book.bids.map(([p, s]) => (
                  <tr key={"b" + p} className="bid">
                    <td>{s}</td>
                    <td>{p}</td>
                    <td />
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        )}
      </div>
      <h4>Completed bars</h4>
      <Candles bars={closed} />
      <div className="table-scroll" tabIndex={0}>
        <table className="lab-diagnostics">
          <thead>
            <tr>
              <th>Method</th>
              <th>Completed</th>
              <th>Mean duration (ms)</th>
              <th>Median (ms)</th>
              <th>Dispersion</th>
              <th>Mean trades</th>
              <th>Mean notional</th>
              <th>Mean overshoot</th>
              <th>Discarded at gaps</th>
              <th>Open</th>
            </tr>
          </thead>
          <tbody>
            {methods.map((m, i) => {
              const bars = results[i].bars.filter(
                (b) => b.triggerSeq <= cursor,
              );
              const d = diagnostics(bars);
              const covered = bars.length ? bars[bars.length - 1].lastSeq : -1;
              return (
                <tr key={m.id}>
                  <td>
                    <a href={basePath + m.docs}>{m.name}</a>
                  </td>
                  <td data-testid={i ? undefined : "bars"}>{d.completed}</td>
                  <td>{format(d.meanDuration, 0)}</td>
                  <td>{format(d.medianDuration, 0)}</td>
                  <td>{format(d.dispersion, 2)}</td>
                  <td>{format(d.meanTrades, 1)}</td>
                  <td>{format(d.meanNotional, 0)}</td>
                  <td>{format(d.meanOvershoot, 2)}</td>
                  <td>{discarded(i)}</td>
                  <td>{covered < cursor ? "1" : "0"}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="takeaway">
        The figures describe this invented stream only. They do not show that
        any method is better than another.
      </p>
    </figure>
  );
}
