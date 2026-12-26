// Stream demonstrations for footprint section E (execution counts) and the
// section F measures that need the bar's opening price. One bar; a gap discards it.
import type { Demo, Output, Params, StreamDemo } from "../types";
import type { MarketEvent } from "../../sampling/types";

type Row = { buy: number; sell: number; t: number; up: number; down: number };
type State = {
  rows: Record<number, Row>;
  open: number | null;
  close: number | null;
  /** Previous trade price, the reference of the price-tick classes. */
  previous: number | null;
};
const empty: State = { rows: {}, open: null, close: null, previous: null };

function add(state: State, event: MarketEvent): State {
  if (event.kind === "gap") return empty;
  if (event.kind !== "trade") return state;
  const { price, qty, side } = event;
  const old = state.rows[price] ?? { buy: 0, sell: 0, t: 0, up: 0, down: 0 };
  const before = state.previous;
  const row: Row = {
    buy: old.buy + (side === 1 ? qty : 0),
    sell: old.sell + (side === -1 ? qty : 0),
    t: old.t + 1,
    up: old.up + Number(before !== null && price > before),
    down: old.down + Number(before !== null && price < before),
  };
  return {
    rows: { ...state.rows, [price]: row },
    open: state.open ?? price,
    close: price,
    previous: price,
  };
}

function view(state: State) {
  const prices = Object.keys(state.rows)
    .map(Number)
    .sort((a, b) => a - b);
  // Dense ladder: an untraded tick between the extremes has zero counts.
  const p: number[] = [];
  for (let x = prices[0]; prices.length && x <= prices[prices.length - 1]; x++)
    p.push(x);
  const rows = p.map(
    (x) => state.rows[x] ?? { buy: 0, sell: 0, t: 0, up: 0, down: 0 },
  );
  const col = (key: keyof Row) => rows.map((r) => r[key]);
  return {
    p,
    t: col("t"),
    up: col("up"),
    down: col("down"),
    delta: rows.map((r) => r.buy - r.sell),
    volume: rows.map((r) => r.buy + r.sell),
    open: state.open!,
    close: state.close!,
  };
}
type View = ReturnType<typeof view>;

const sum = (x: number[]) => x.reduce((t, y) => t + y, 0);
const div = (x: number, y: number) => (y === 0 ? null : x / y);
const sign = (x: number) => Math.sign(x) + 0;

type Trade = [price: number, qty: number, side: 1 | -1];
const trades = (list: Trade[]): MarketEvent[] =>
  list.map(([price, qty, side], i) => ({
    kind: "trade",
    t: i * 100,
    price,
    qty,
    side,
  }));
const base = trades([
  [100, 2, -1],
  [101, 1, 1],
  [101, 3, 1],
  [102, 4, 1],
  [101, 1, -1],
  [102, 2, 1],
  [103, 5, 1],
  [102, 2, -1],
  [103, 1, 1],
  [102, 1, -1],
]);
const divergent = trades([
  [102, 6, 1],
  [101, 1, -1],
  [101, 2, 1],
]);

function demo(
  slug: string,
  title: string,
  values: (number | null)[],
  measure: (v: View, params: Params) => Output,
  events: MarketEvent[] = base,
): StreamDemo<State> {
  return {
    kind: "stream",
    id: `footprint/${slug}`,
    title,
    params: [],
    init: () => empty,
    step: (state, event, params) => {
      const next = add(state, event);
      const out =
        next.close === null
          ? { value: null, vars: {} }
          : measure(view(next), params);
      return { state: next, ...out };
    },
    example: { events, params: {}, values },
  };
}

const share = (x: number[], v: View): Output => ({
  value: div(sum(x), sum(v.t)),
  vars: { counted: sum(x), trades: sum(v.t) },
});
/** Sum of x strictly above the close level, minus the sum strictly below. */
function aboveBelow(x: number[], v: View): Output {
  const above = sum(x.filter((_, i) => v.p[i] > v.close));
  const below = sum(x.filter((_, i) => v.p[i] < v.close));
  return {
    value: above - below,
    vars: { above, below, at_close: sum(x) - above - below },
  };
}
const total = (v: View) => sum(v.delta);

export const streamDemos: Demo[] = [
  demo(
    "total-tick-count",
    "Execution count",
    [1, 2, 3, 4, 5, 6, 7, 8, 9, 10],
    (v) => ({
      value: sum(v.t),
      vars: { by_level: v.t.join(", ") },
    }),
  ),
  demo(
    "uptick-share",
    "Uptick share",
    [0, 1 / 2, 1 / 3, 2 / 4, 2 / 5, 3 / 6, 4 / 7, 4 / 8, 5 / 9, 5 / 10],
    (v) => share(v.up, v),
  ),
  demo(
    "downtick-share",
    "Downtick share",
    [0, 0, 0, 0, 1 / 5, 1 / 6, 1 / 7, 2 / 8, 2 / 9, 3 / 10],
    (v) => share(v.down, v),
  ),
  demo(
    "uptick-downtick-imbalance",
    "Uptick minus downtick share",
    [0, 1 / 2, 1 / 3, 2 / 4, 1 / 5, 2 / 6, 3 / 7, 2 / 8, 3 / 9, 2 / 10],
    (v) =>
      share(
        v.up.map((u, i) => u - v.down[i]),
        v,
      ),
  ),
  demo(
    "aggression-concentration",
    "Execution-count concentration",
    [1, 1 / 2, 2 / 3, 2 / 4, 3 / 5, 3 / 6, 3 / 7, 3 / 8, 3 / 9, 4 / 10],
    (v) => ({
      value: div(Math.max(...v.t), sum(v.t)),
      vars: { max_count: Math.max(...v.t), trades: sum(v.t) },
    }),
  ),
  demo(
    "aggression-center-of-mass",
    "Execution-count center of mass",
    [
      100,
      201 / 2,
      302 / 3,
      404 / 4,
      505 / 5,
      607 / 6,
      710 / 7,
      812 / 8,
      915 / 9,
      1017 / 10,
    ],
    (v) => ({
      value: div(sum(v.t.map((t, i) => t * v.p[i])), sum(v.t)),
      vars: { trades: sum(v.t) },
    }),
  ),
  demo(
    "aggression-slope-vs-level",
    "Execution-count slope across price",
    [null, 0, 1, 0, 0, 1 / 2, -1 / 10, 0, 3 / 10, 4 / 10],
    (v) => {
      const mid = (v.p[0] + v.p[v.p.length - 1]) / 2;
      const x = v.p.map((p) => p - mid);
      return {
        value: div(sum(x.map((u, i) => u * v.t[i])), sum(x.map((u) => u * u))),
        vars: { levels: v.p.length },
      };
    },
  ),
  demo(
    "uptick-dominance-above-vs-below-close",
    "Upticks above and below the close",
    [0, 0, 0, -1, 1, -1, -3, 0, -3, 1],
    (v) => aboveBelow(v.up, v),
  ),
  demo(
    "downtick-dominance-above-vs-below-close",
    "Downticks above and below the close",
    [0, 0, 0, 0, 0, -1, -1, -1, -2, -1],
    (v) => aboveBelow(v.down, v),
  ),
  demo(
    "aggression-vs-volume-ratio",
    "Executions per unit volume",
    [
      1 / 2,
      2 / 3,
      3 / 6,
      4 / 10,
      5 / 11,
      6 / 13,
      7 / 18,
      8 / 20,
      9 / 21,
      10 / 22,
    ],
    (v) => ({
      value: div(sum(v.t), sum(v.volume)),
      vars: {
        trades: sum(v.t),
        volume: sum(v.volume),
        mean_trade_size: div(sum(v.volume), sum(v.t)),
      },
    }),
  ),
  demo(
    "pressure-per-execution",
    "Absolute delta per execution",
    [2, 3 / 2, 6 / 3, 10 / 4, 9 / 5, 11 / 6, 16 / 7, 14 / 8, 15 / 9, 14 / 10],
    (v) => ({
      value: div(sum(v.delta.map(Math.abs)), sum(v.t)),
      vars: { abs_delta: sum(v.delta.map(Math.abs)), trades: sum(v.t) },
    }),
  ),
  demo(
    "efficiency-per-execution",
    "Bar price change per execution",
    [0, 1 / 2, 1 / 3, 2 / 4, 1 / 5, 2 / 6, 3 / 7, 2 / 8, 3 / 9, 2 / 10],
    (v) => ({
      value: div(Math.abs(v.close - v.open), sum(v.t)),
      vars: { open: v.open, close: v.close, trades: sum(v.t) },
    }),
  ),
  demo(
    "footprint-bar-agreement",
    "Delta sign times bar direction",
    [0, -1, 1, 1, 1, 1, 1, 1, 1, 1],
    (v) => ({
      value: sign(total(v)) * sign(v.close - v.open) + 0,
      vars: { delta: total(v), price_change: v.close - v.open },
    }),
  ),
  demo(
    "contrarian-footprint",
    "Delta and bar direction differ",
    [1, 1, 1],
    (v) => ({
      value: Number(sign(total(v)) !== sign(v.close - v.open)),
      vars: { delta: total(v), price_change: v.close - v.open },
    }),
    divergent,
  ),
];
