"use client";
import type { Bar, MarketEvent, Step } from "@/lib/sampling";

export const W = 900;
const left = 46;
const right = 8;

export type View = {
  events: MarketEvent[];
  /** First and current event index; nothing after `cursor` is drawn. */
  start: number;
  cursor: number;
  /** Events the full-width window holds. */
  span: number;
  axis: "events" | "time";
};

export function scale(view: View) {
  const { events, start, cursor, span, axis } = view;
  const from = axis === "time" ? events[start].t : start;
  const to =
    axis === "time"
      ? Math.max(events[cursor].t, from + 1)
      : Math.max(start + span - 1, start + 1);
  return (i: number) =>
    left +
    ((W - left - right) * ((axis === "time" ? events[i].t : i) - from)) /
      (to - from);
}

/** Alternating shading and closing lines of the bars visible so far. */
function Boundaries({
  view,
  bars,
  height,
  labels,
}: {
  view: View;
  bars: Bar[];
  height: number;
  labels?: boolean;
}) {
  const x = scale(view);
  return bars
    .filter((b) => b.triggerSeq <= view.cursor && b.lastSeq >= view.start)
    .map((b) => {
      const a = x(Math.max(b.firstSeq, view.start));
      const z = x(b.lastSeq);
      return (
        <g key={b.id}>
          <rect
            x={a}
            width={Math.max(z - a, 1)}
            height={height}
            className={b.id % 2 ? "shade odd" : "shade"}
          />
          <line x1={z} x2={z} y2={height} className="boundary">
            <title>{`Bar ${b.id}: ${b.reason}`}</title>
          </line>
          {labels && z - a > 14 && (
            <text x={(a + z) / 2} y={11} textAnchor="middle">
              {b.id}
            </text>
          )}
        </g>
      );
    });
}

const range = (values: number[], pad = 1) => {
  if (!values.length) return [0, 1];
  const low = Math.min(...values);
  const high = Math.max(...values);
  return low === high ? [low - pad, high + pad] : [low, high];
};

function visible(view: View) {
  return view.events
    .slice(view.start, view.cursor + 1)
    .map((event, i) => ({ event, i: view.start + i }));
}

export function PriceChart({
  view,
  bars,
  onPick,
}: {
  view: View;
  bars: Bar[];
  onPick: (i: number) => void;
}) {
  const H = 240;
  const x = scale(view);
  const shown = visible(view);
  const prices = shown.flatMap(({ event: e }) =>
    e.kind === "trade"
      ? [e.price]
      : e.kind === "book"
        ? [e.bids[0]?.[0], e.asks[0]?.[0]].filter((p) => p !== undefined)
        : [],
  );
  const [low, high] = range(prices);
  const y = (p: number) => H - 16 - ((p - low) / (high - low)) * (H - 32);
  const quote = (venue: "A" | "B", side: "bids" | "asks") => {
    let path = "";
    let pen = false;
    for (const { event: e, i } of shown) {
      if (e.kind === "gap") pen = false;
      if (e.kind !== "book" || (e.venue ?? "A") !== venue || !e[side].length)
        continue;
      const at = y(e[side][0][0]);
      path += pen ? `H${x(i)}V${at}` : `M${x(i)} ${at}`;
      pen = true;
    }
    return path;
  };
  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      role="img"
      aria-label="Trades, quotes and bar boundaries up to the current event"
      onClick={(e) => {
        const box = e.currentTarget.getBoundingClientRect();
        const at = ((e.clientX - box.left) / box.width) * W;
        const nearest = shown.reduce((best, { i }) =>
          Math.abs(x(i) - at) < Math.abs(x(best.i) - at)
            ? { ...best, i }
            : best,
        );
        onPick(nearest.i);
      }}
    >
      <Boundaries view={view} bars={bars} height={H} labels />
      {[low, high].map((p) => (
        <text key={p} x={4} y={y(p) + 4}>
          {p}
        </text>
      ))}
      <path d={quote("A", "bids")} className="bid" />
      <path d={quote("A", "asks")} className="ask" />
      <path d={quote("B", "bids")} className="bid venue-b" />
      <path d={quote("B", "asks")} className="ask venue-b" />
      {shown.map(({ event: e, i }) =>
        e.kind === "trade" ? (
          <circle
            key={i}
            cx={x(i)}
            cy={y(e.price)}
            r={Math.min(2 + Math.sqrt(e.qty) / 1.6, 11)}
            className={
              e.side === 1 ? "buy" : e.side === -1 ? "sell" : "unknown"
            }
          />
        ) : e.kind === "gap" ? (
          <g key={i}>
            <line x1={x(i)} x2={x(i)} y2={H} className="outage" />
            <text x={x(i) + 4} y={H - 4}>
              feed gap
            </text>
          </g>
        ) : null,
      )}
      <line x1={x(view.cursor)} x2={x(view.cursor)} y2={H} className="cursor" />
    </svg>
  );
}

export function StatisticChart({
  view,
  steps,
  bars,
  label,
}: {
  view: View;
  steps: Step[];
  bars: Bar[];
  label: string;
}) {
  const H = 150;
  const x = scale(view);
  const shown = steps.slice(view.start, view.cursor + 1);
  const signed = shown.some((s) => (s.value ?? 0) < 0);
  const values = shown.flatMap((s) =>
    [
      s.value,
      s.threshold,
      signed && s.threshold !== null ? -s.threshold : null,
      s.positive ?? null,
      s.negative ?? null,
    ].filter((v): v is number => v !== null),
  );
  const [low, high] = range([0, ...values]);
  const y = (v: number) => H - 6 - ((v - low) / (high - low)) * (H - 20);
  const line = (get: (s: Step) => number | null | undefined) => {
    let path = "";
    let pen = false;
    for (const s of shown) {
      const v = get(s);
      if (v === null || v === undefined) {
        pen = false;
        continue;
      }
      path += `${pen ? "L" : "M"}${x(s.seq)} ${y(v)}`;
      pen = !s.closed;
    }
    return path;
  };
  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      role="img"
      aria-label={`${label} against its threshold`}
    >
      <Boundaries view={view} bars={bars} height={H} />
      <line x1={left} x2={W} y1={y(0)} y2={y(0)} className="zero" />
      <text x={4} y={11}>
        {Number(high.toPrecision(3))}
      </text>
      <text x={4} y={H - 4}>
        {Number(low.toPrecision(3))}
      </text>
      <path d={line((s) => s.threshold)} className="threshold" />
      {signed && (
        <path
          d={line((s) => (s.threshold === null ? null : -s.threshold))}
          className="threshold"
        />
      )}
      <path d={line((s) => s.positive)} className="positive" />
      <path d={line((s) => s.negative)} className="negative" />
      <path d={line((s) => s.value)} className="statistic" />
      {shown.map(
        (s) =>
          s.closed &&
          s.value !== null && (
            <circle
              key={s.seq}
              cx={x(s.seq)}
              cy={y(s.value)}
              r={3.5}
              className="crossing"
            />
          ),
      )}
      <line x1={x(view.cursor)} x2={x(view.cursor)} y2={H} className="cursor" />
    </svg>
  );
}

/** One strip per compared method, on the shared horizontal axis. */
export function Lane({
  view,
  bars,
  label,
}: {
  view: View;
  bars: Bar[];
  label: string;
}) {
  return (
    <svg viewBox={`0 0 ${W} 30`} role="img" aria-label={`Bars of ${label}`}>
      <Boundaries view={view} bars={bars} height={30} labels />
      <text x={left + 4} y={26}>
        {label}
      </text>
    </svg>
  );
}

export function Candles({ bars }: { bars: Bar[] }) {
  const H = 110;
  const shown = bars.filter((b) => b.open !== null).slice(-40);
  const [low, high] = range(shown.flatMap((b) => [b.low!, b.high!]));
  const y = (p: number) => H - 14 - ((p - low) / (high - low)) * (H - 24);
  const slot = (W - left) / 40;
  if (!shown.length)
    return <p>No completed bar contains a trade yet, so there is no candle.</p>;
  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      role="img"
      aria-label="Candles of the latest completed bars"
    >
      {shown.map((b, n) => {
        const at = left + n * slot + slot / 2;
        const up = b.close! >= b.open!;
        return (
          <g key={b.id} className={up ? "candle up" : "candle down"}>
            <title>{`Bar ${b.id}: ${b.trades} trades, volume ${b.volume}`}</title>
            <line x1={at} x2={at} y1={y(b.high!)} y2={y(b.low!)} />
            <rect
              x={at - slot / 3}
              width={(slot * 2) / 3}
              y={y(Math.max(b.open!, b.close!))}
              height={Math.max(1.5, Math.abs(y(b.open!) - y(b.close!)))}
            />
            <text x={at} y={H - 2} textAnchor="middle">
              {b.id}
            </text>
          </g>
        );
      })}
    </svg>
  );
}
