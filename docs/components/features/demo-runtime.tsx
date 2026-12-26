"use client";
import { useId, useMemo, useState } from "react";
import { scenarios, stream, type ScenarioId } from "@/data/market";
import { demos } from "@/lib/features/demos";
import type {
  Level,
  Output,
  Params,
  Profile,
  SequenceDemo,
  SpatialDemo,
  StreamDemo,
} from "@/lib/features/types";
import type { MarketEvent, ParamSpec } from "@/lib/sampling/types";

export default function DemoRuntime({ id }: { id: string }) {
  const demo = demos.find((d) => d.id === id);
  if (!demo) return <p role="alert">Unknown demonstration {id}.</p>;
  return (
    <figure
      className="lab feat not-prose"
      aria-label={demo.title}
      data-demo={id}
    >
      <figcaption>
        <strong>Demonstration: {demo.title}</strong>
        <span className="illustrative">Illustrative data</span>
      </figcaption>
      {demo.kind === "stream" ? (
        <Stream demo={demo} />
      ) : demo.kind === "spatial" ? (
        <Spatial demo={demo} />
      ) : (
        <Sequence demo={demo} />
      )}
    </figure>
  );
}

function format(v: unknown): string {
  if (v === null || v === undefined) return "—";
  if (typeof v === "number")
    return Number.isFinite(v) ? String(Number(v.toPrecision(6))) : String(v);
  if (typeof v === "string") return v;
  if (Array.isArray(v)) {
    const tail = v.slice(-6).map(format).join(", ");
    return v.length > 6 ? `[${v.length} items; last: ${tail}]` : `[${tail}]`;
  }
  if (v instanceof Map || v instanceof Set) return format([...v]);
  if (typeof v === "object") {
    const entries = Object.entries(v);
    const shown = entries
      .slice(0, 8)
      .map(([k, x]) => `${k}: ${format(x)}`)
      .join(", ");
    return `{${shown}${entries.length > 8 ? ", …" : ""}}`;
  }
  return String(v);
}

function Pairs({ values, empty }: { values: unknown; empty: string }) {
  const entries =
    values && typeof values === "object" && !Array.isArray(values)
      ? Object.entries(values)
      : values === null || values === undefined
        ? []
        : [["state", values] as [string, unknown]];
  if (!entries.length) return <p>{empty}</p>;
  return (
    <dl>
      {entries.map(([key, value]) => (
        <div key={key}>
          <dt>{key}</dt>
          <dd>{format(value)}</dd>
        </div>
      ))}
    </dl>
  );
}

const defaultsOf = (specs: ParamSpec[]): Params =>
  Object.fromEntries(specs.map((p) => [p.key, p.default]));

function Controls({
  specs,
  values,
  onChange,
}: {
  specs: ParamSpec[];
  values: Params;
  onChange: (next: Params) => void;
}) {
  if (!specs.length) return null;
  return (
    <div className="lab-params" role="group" aria-label="Parameters">
      {specs.map((p) => (
        <label key={p.key} title={p.meaning}>
          <span>
            {p.label} <i>{p.symbol}</i> = {format(values[p.key])}{" "}
            {p.unit !== "none" && p.unit}
          </span>
          <input
            type="range"
            aria-label={p.label}
            min={p.min}
            max={p.max}
            step={p.step}
            value={values[p.key]}
            onChange={(e) =>
              onChange({ ...values, [p.key]: Number(e.target.value) })
            }
          />
        </label>
      ))}
    </div>
  );
}

function Value({ value }: { value: number | null }) {
  return (
    <p className="feat-value" aria-live="polite">
      Value: <output>{format(value)}</output>{" "}
      <span>
        {value === null ? "undefined or still warming up" : "defined"}
      </span>
    </p>
  );
}

/** A line with breaks at undefined values; dashed rules mark feed gaps. */
function Chart({
  values,
  cursor,
  gaps = [],
  label,
}: {
  values: (number | null)[];
  cursor?: number;
  gaps?: number[];
  label: string;
}) {
  const defined = values.filter(
    (v): v is number => v !== null && Number.isFinite(v),
  );
  if (!defined.length) return <p>No defined value in this series yet.</p>;
  let min = defined.reduce((a, b) => Math.min(a, b));
  let max = defined.reduce((a, b) => Math.max(a, b));
  if (min === max) [min, max] = [min - 1, max + 1];
  const width = 640;
  const height = 170;
  const x = (i: number) =>
    8 + (values.length > 1 ? (i / (values.length - 1)) * (width - 16) : 0);
  const y = (v: number) => 22 + ((max - v) / (max - min)) * (height - 44);
  let path = "";
  let pen = false;
  values.forEach((v, i) => {
    if (v === null || !Number.isFinite(v)) pen = false;
    else {
      path += `${pen ? "L" : "M"}${x(i).toFixed(1)} ${y(v).toFixed(1)}`;
      pen = true;
    }
  });
  const current = cursor === undefined ? null : values[cursor];
  return (
    <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label={label}>
      {min < 0 && max > 0 && (
        <line className="zero" x1={0} x2={width} y1={y(0)} y2={y(0)} />
      )}
      {gaps.map((i) => (
        <line key={i} className="outage" x1={x(i)} x2={x(i)} y1={0} y2={height}>
          <title>Feed gap</title>
        </line>
      ))}
      <path className="statistic" d={path} />
      {values.map((v, i) =>
        v !== null &&
        Number.isFinite(v) &&
        (values[i - 1] ?? null) === null &&
        (values[i + 1] ?? null) === null ? (
          <circle key={i} className="point" cx={x(i)} cy={y(v)} r={2.5} />
        ) : null,
      )}
      {cursor !== undefined && (
        <line
          className="cursor"
          x1={x(cursor)}
          x2={x(cursor)}
          y1={0}
          y2={height}
        />
      )}
      {current !== null && current !== undefined && (
        <circle className="point" cx={x(cursor!)} cy={y(current)} r={4} />
      )}
      <text x={8} y={14}>
        max {format(max)}
      </text>
      <text x={8} y={height - 6}>
        min {format(min)}
      </text>
    </svg>
  );
}

function describe(e: MarketEvent) {
  const venue = "venue" in e && e.venue === "B" ? "venue B " : "";
  const at = `t = ${e.t} ms · `;
  if (e.kind === "trade")
    return `${at}${venue}trade: ${e.side === 1 ? "buy" : e.side === -1 ? "sell" : "unknown side"} ${e.qty} at tick ${e.price}`;
  if (e.kind === "book") {
    const side = (levels: [number, number][]) =>
      levels.map(([p, s]) => `${s}@${p}`).join(" ") || "empty";
    return `${at}${venue}book: bid ${side(e.bids)} · ask ${side(e.asks)}`;
  }
  return at + (e.kind === "gap" ? "feed gap" : "timer tick");
}

function Stream({ demo }: { demo: StreamDemo<unknown> }) {
  const [source, setSource] = useState<"example" | ScenarioId>("example");
  const [params, setParams] = useState<Params>({
    ...defaultsOf(demo.params),
    ...demo.example.params,
  });
  const [at, setAt] = useState(0);
  const events = useMemo(
    () => (source === "example" ? demo.example.events : stream(source)),
    [demo, source],
  );
  const run = useMemo(() => {
    let state = demo.init(params);
    const initial = state;
    const steps = events.map((event) => {
      const result = demo.step(state, event, params);
      state = result.state;
      return result;
    });
    return { initial, steps };
  }, [demo, events, params]);
  const series = useMemo(() => run.steps.map((s) => s.value), [run]);
  const gaps = useMemo(
    () => events.flatMap((e, i) => (e.kind === "gap" ? [i] : [])),
    [events],
  );
  const last = events.length - 1;
  const cursor = Math.min(at, last);
  const step = run.steps[cursor];
  const previous = cursor ? run.steps[cursor - 1].state : run.initial;
  const go = (i: number) => setAt(Math.max(0, Math.min(i, last)));
  return (
    <>
      <div className="lab-controls">
        <label>
          Data
          <select
            value={source}
            onChange={(e) => {
              const next = e.target.value as "example" | ScenarioId;
              setSource(next);
              setAt(0);
              setParams(
                next === "example"
                  ? { ...defaultsOf(demo.params), ...demo.example.params }
                  : defaultsOf(demo.params),
              );
            }}
          >
            <option value="example">Worked example</option>
            {Object.entries(scenarios).map(([key, name]) => (
              <option key={key} value={key}>
                {name}
              </option>
            ))}
          </select>
        </label>
      </div>
      <Controls specs={demo.params} values={params} onChange={setParams} />
      <div className="lab-playback" role="group" aria-label="Playback">
        <button type="button" onClick={() => go(0)}>
          First
        </button>
        <button type="button" onClick={() => go(cursor - 1)}>
          Step back
        </button>
        <button type="button" onClick={() => go(cursor + 1)}>
          Step forward
        </button>
        <button type="button" onClick={() => go(last)}>
          Last
        </button>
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
      <p className="feat-event">{describe(events[cursor])}</p>
      <Value value={step.value} />
      <Chart
        values={series}
        cursor={cursor}
        gaps={gaps}
        label={`${demo.title}: value after each event`}
      />
      <div className="lab-panels">
        <section>
          <h4>Substitution</h4>
          <Pairs values={step.vars} empty="No intermediate quantities." />
        </section>
        <section>
          <h4>Previous state</h4>
          <Pairs values={previous} empty="Empty." />
        </section>
        <section>
          <h4>Updated state</h4>
          <Pairs values={step.state} empty="Empty." />
        </section>
      </div>
    </>
  );
}

/** Keeps what is being typed; reports only finite numbers. */
function NumberInput({
  value,
  label,
  integer,
  min,
  onChange,
}: {
  value: number;
  label: string;
  integer?: boolean;
  min?: number;
  onChange: (v: number) => void;
}) {
  const [draft, setDraft] = useState<string>();
  return (
    <input
      type="number"
      aria-label={label}
      value={draft ?? value}
      min={min}
      step={integer ? 1 : "any"}
      onChange={(e) => {
        setDraft(e.target.value);
        const n = Number(e.target.value);
        if (e.target.value === "" || !Number.isFinite(n)) return;
        if (min !== undefined && n < min) return;
        onChange(integer ? Math.round(n) : n);
      }}
      onBlur={() => setDraft(undefined)}
    />
  );
}

function compute<T extends Output>(run: () => T): T | { error: string } {
  try {
    return run();
  } catch (error) {
    return { error: error instanceof Error ? error.message : String(error) };
  }
}

function Spatial({ demo }: { demo: SpatialDemo }) {
  const initial = () => ({
    profile: demo.example.profile,
    params: { ...defaultsOf(demo.params), ...demo.example.params },
    version: 0,
  });
  const [{ profile, params, version }, set] = useState(initial);
  const change = (next: Partial<Profile>) =>
    set((s) => ({ ...s, profile: { ...s.profile, ...next } }));
  const edit = (i: number, next: Partial<Level>) =>
    change({
      levels: profile.levels.map((l, j) => (j === i ? { ...l, ...next } : l)),
    });
  const book = demo.example.profile.levels.some(
    (l) => l.bid !== undefined || l.ask !== undefined,
  );
  const columns = [
    ["buy", "Buy volume"],
    ["sell", "Sell volume"],
    ...(book
      ? ([
          ["bid", "Bid quantity"],
          ["ask", "Ask quantity"],
        ] as const)
      : []),
  ] as ["buy" | "sell" | "bid" | "ask", string][];
  const result = compute(() => demo.compute(profile, params));
  const perLevel = "error" in result ? undefined : result.perLevel;
  const scale = Math.max(
    0,
    ...(perLevel ?? []).map((v) =>
      v !== null && Number.isFinite(v) ? Math.abs(v) : 0,
    ),
  );
  const order = profile.levels
    .map((_, i) => i)
    .sort((a, b) => profile.levels[b].price - profile.levels[a].price);
  const prices = profile.levels.map((l) => l.price);
  const duplicated = new Set(prices).size !== prices.length;
  return (
    <>
      <Controls
        specs={demo.params}
        values={params}
        onChange={(next) => set((s) => ({ ...s, params: next }))}
      />
      <div className="lab-controls">
        <label>
          Close or reference price (ticks)
          <NumberInput
            key={version}
            label="Close or reference price in ticks"
            integer
            value={profile.close}
            onChange={(close) => change({ close })}
          />
        </label>
        <button
          type="button"
          onClick={() =>
            change({
              levels: [
                ...profile.levels,
                {
                  price: prices.length
                    ? Math.max(...prices) + 1
                    : profile.close,
                  buy: 0,
                  sell: 0,
                  ...(book ? { bid: 0, ask: 0 } : {}),
                },
              ],
            })
          }
        >
          Add level
        </button>
        <button
          type="button"
          onClick={() => set({ ...initial(), version: version + 1 })}
        >
          Reset
        </button>
      </div>
      <div className="table-scroll" tabIndex={0}>
        <table className="feat-levels">
          <thead>
            <tr>
              <th>Price (tick)</th>
              {columns.map(([key, name]) => (
                <th key={key}>{name}</th>
              ))}
              {perLevel && <th>Per level</th>}
              <th>
                <span className="sr-only">Remove</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {order.map((i) => {
              const level = profile.levels[i];
              const v = perLevel?.[i] ?? null;
              const name = `level ${i + 1}`;
              return (
                <tr
                  key={`${version}-${i}`}
                  data-close={level.price === profile.close || undefined}
                >
                  <td>
                    <NumberInput
                      label={`Price, ${name}`}
                      integer
                      value={level.price}
                      onChange={(price) => edit(i, { price })}
                    />
                  </td>
                  {columns.map(([key, column]) => (
                    <td key={key}>
                      <NumberInput
                        label={`${column}, ${name}`}
                        min={0}
                        value={level[key] ?? 0}
                        onChange={(n) => edit(i, { [key]: n })}
                      />
                    </td>
                  ))}
                  {perLevel && (
                    <td>
                      <span className="feat-bar" aria-hidden="true">
                        {v !== null && Number.isFinite(v) && scale > 0 && (
                          <span
                            className={v < 0 ? "negative" : "positive"}
                            style={{
                              width: `${(Math.abs(v) / scale) * 50}%`,
                              [v < 0 ? "right" : "left"]: "50%",
                            }}
                          />
                        )}
                      </span>
                      {format(v)}
                    </td>
                  )}
                  <td>
                    <button
                      type="button"
                      aria-label={`Remove ${name}`}
                      onClick={() =>
                        set((s) => ({
                          ...s,
                          profile: {
                            ...s.profile,
                            levels: s.profile.levels.filter((_, j) => j !== i),
                          },
                          version: s.version + 1,
                        }))
                      }
                    >
                      ×
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {duplicated && (
        <p role="alert">
          Two levels share a price. A footprint has one row per price.
        </p>
      )}
      {"error" in result ? (
        <p role="alert">{result.error}</p>
      ) : (
        <>
          <Value value={result.value} />
          <div className="lab-panels">
            <section>
              <h4>Substitution</h4>
              <Pairs values={result.vars} empty="No intermediate quantities." />
            </section>
          </div>
        </>
      )}
    </>
  );
}

const parse = (text: string) => {
  const tokens = text.split(/[\s,;]+/).filter(Boolean);
  const numbers = tokens.map(Number);
  const bad = tokens.filter((_, i) => !Number.isFinite(numbers[i]));
  return { numbers, bad };
};

function Sequence({ demo }: { demo: SequenceDemo }) {
  const example = demo.example.input.join(", ");
  const [text, setText] = useState(example);
  const [params, setParams] = useState<Params>({
    ...defaultsOf(demo.params),
    ...demo.example.params,
  });
  const note = useId();
  const { numbers, bad } = parse(text);
  const tooLong = numbers.length > 512;
  const result =
    bad.length || tooLong
      ? {
          error: tooLong
            ? "At most 512 values."
            : `Not a number: ${bad.slice(0, 3).join(" ")}`,
        }
      : compute(() => demo.compute(numbers, params));
  return (
    <>
      <div className="lab-controls">
        <label className="lab-scrub">
          {demo.inputLabel}
          <input
            type="text"
            className="feat-sequence"
            spellCheck={false}
            value={text}
            aria-invalid={"error" in result}
            aria-describedby={note}
            onChange={(e) => setText(e.target.value)}
          />
        </label>
        <button
          type="button"
          onClick={() => {
            setText(example);
            setParams({ ...defaultsOf(demo.params), ...demo.example.params });
          }}
        >
          Reset
        </button>
      </div>
      <p id={note} className="feat-note">
        Separate values with commas or spaces.
      </p>
      <Controls specs={demo.params} values={params} onChange={setParams} />
      {"error" in result ? (
        <p role="alert">{result.error}</p>
      ) : (
        <>
          <Value value={result.value} />
          {result.series && (
            <Chart
              values={result.series}
              label={`${demo.title}: output series`}
            />
          )}
          <div className="lab-panels">
            <section>
              <h4>Substitution</h4>
              <Pairs values={result.vars} empty="No intermediate quantities." />
            </section>
            {result.series && (
              <section>
                <h4>Series</h4>
                <p>{result.series.map(format).join(", ")}</p>
              </section>
            )}
          </div>
        </>
      )}
    </>
  );
}
