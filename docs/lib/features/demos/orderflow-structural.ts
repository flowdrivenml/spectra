// Demonstrations for features/structural/*.
import type { MarketEvent } from "../../sampling/types";
import type { Demo, Params } from "../types";
import {
  books,
  sequence,
  spec,
  stream,
  tape,
  valid,
  type BookEvent,
  type Loose,
  type Trade,
} from "./orderflow-common";

type Held = { value: number | null };

/** A value read from each trade; other events leave it in place, a gap clears it. */
const perTrade = (
  id: string,
  title: string,
  read: (e: Trade) => Loose,
  values: (number | null)[],
) =>
  stream<Held>(
    id,
    title,
    [],
    () => ({ value: null }),
    (state, e) => {
      if (e.kind === "gap")
        return { state: { value: null }, value: null, vars: {} };
      if (e.kind !== "trade") return { state, value: state.value, vars: {} };
      const out = read(e);
      return { state: { value: out.value }, ...out };
    },
    tape,
    values,
  );

/** A function of the current book only; invalid or gapped states give null. */
const perBook = (
  id: string,
  title: string,
  read: (b: BookEvent, p: Params) => Loose,
  values: (number | null)[],
  params: ReturnType<typeof spec>[] = [],
  exampleParams: Params = {},
) =>
  stream<Held>(
    id,
    title,
    params,
    () => ({ value: null }),
    (state, e, p) => {
      if (e.kind === "gap")
        return { state: { value: null }, value: null, vars: {} };
      if (e.kind !== "book") return { state, value: state.value, vars: {} };
      const out = valid(e)
        ? read(e, p)
        : { value: null, vars: { reason: "invalid book" } };
      return { state: { value: out.value }, ...out };
    },
    books,
    values,
    exampleParams,
  );

const top = (b: BookEvent) => ({
  pb: b.bids[0][0],
  qb: b.bids[0][1],
  pa: b.asks[0][0],
  qa: b.asks[0][1],
});

const L = spec(
  "levels",
  "L",
  "Levels per side",
  1,
  10,
  1,
  3,
  "levels",
  "Number of price levels summed on each side",
  "Covers liquidity further from the touch",
);

const sum = (side: [number, number][], n: number) =>
  side.slice(0, n).reduce((a, [, q]) => a + q, 0);
const enough = (b: BookEvent, n: number) =>
  b.bids.length >= n && b.asks.length >= n;

const perLevels = (
  id: string,
  title: string,
  f: (b: BookEvent, n: number) => Loose,
  values: (number | null)[],
) =>
  perBook(
    id,
    title,
    (b, p) =>
      enough(b, p.levels)
        ? f(b, p.levels)
        : { value: null, vars: { reason: "fewer than L levels" } },
    values,
    [L],
    { levels: 2 },
  );

// Tick rule and quote rule.
type Inference = { last: number | null; dir: 1 | -1 | 0; mid: number | null };
const fresh: Inference = { last: null, dir: 0, mid: null };

const quotedTape: MarketEvent[] = [
  tape[0],
  books[0],
  { kind: "trade", t: 50, price: 101, qty: 1, side: 0 },
  { kind: "trade", t: 60, price: 100, qty: 1, side: 0 },
  { kind: "trade", t: 70, price: 100, qty: 1, side: 0 },
  books[3],
  books[4],
  { kind: "trade", t: 1100, price: 104, qty: 1, side: 0 },
];

const inferred = stream<Inference>(
  "structural/inferred-trade-direction",
  "Tick rule and quote rule",
  [
    spec(
      "method",
      "M",
      "Method",
      0,
      1,
      1,
      1,
      "0 tick rule, 1 quote then tick",
      "Which inference rule is applied",
      "Switches from the tick rule to the quote rule",
    ),
  ],
  () => fresh,
  (state, e, p) => {
    if (e.kind === "gap") return { state: fresh, value: null, vars: {} };
    if (e.kind === "book") {
      const mid = valid(e) ? (e.bids[0][0] + e.asks[0][0]) / 2 : null;
      return { state: { ...state, mid }, value: null, vars: { mid } };
    }
    if (e.kind !== "trade") return { state, value: null, vars: {} };
    let tick = state.dir;
    if (state.last !== null && e.price !== state.last)
      tick = e.price > state.last ? 1 : -1;
    let sign = tick;
    let rule = "tick";
    if (p.method === 1 && state.mid !== null && e.price !== state.mid) {
      sign = e.price > state.mid ? 1 : -1;
      rule = "quote";
    }
    return {
      state: { ...state, last: e.price, dir: tick },
      value: sign,
      vars: {
        rule,
        mid: state.mid,
        "previous price": state.last,
        "tick-rule sign": tick,
      },
    };
  },
  quotedTape,
  [0, null, 1, -1, -1, null, null, 1],
  { method: 1 },
);

// Observed increases and reductions on prices covered by both books.
function changes(a: BookEvent, b: BookEvent) {
  let up = 0;
  let down = 0;
  for (const side of ["bids", "asks"] as const) {
    const prev = new Map(a[side]);
    const next = new Map(b[side]);
    const worstA = a[side][a[side].length - 1][0];
    const worstB = b[side][b[side].length - 1][0];
    const covered = (price: number) =>
      side === "bids"
        ? price >= Math.max(worstA, worstB)
        : price <= Math.min(worstA, worstB);
    for (const price of new Set([...prev.keys(), ...next.keys()])) {
      if (!covered(price)) continue;
      const d = (next.get(price) ?? 0) - (prev.get(price) ?? 0);
      if (d > 0) up += d;
      else down -= d;
    }
  }
  return { up, down };
}

const transition = (
  id: string,
  title: string,
  key: "up" | "down",
  values: (number | null)[],
) =>
  stream<{ book: BookEvent | null }>(
    id,
    title,
    [],
    () => ({ book: null }),
    (state, e) => {
      if (e.kind === "gap")
        return { state: { book: null }, value: null, vars: {} };
      if (e.kind !== "book") return { state, value: null, vars: {} };
      if (!valid(e)) return { state: { book: null }, value: null, vars: {} };
      if (!state.book) return { state: { book: e }, value: null, vars: {} };
      const c = changes(state.book, e);
      return {
        state: { book: e },
        value: c[key],
        vars: { increase: c.up, reduction: c.down, net: c.up - c.down },
      };
    },
    books,
    values,
  );

const last = (a: number[]) => (a.length ? a[a.length - 1] : null);

export const structuralDemos: Demo[] = [
  perTrade(
    "structural/trade-price",
    "Last trade price",
    (e) => ({ value: e.price, vars: { "price (ticks)": e.price } }),
    [100, 101, 101, 100, 102, null, 104],
  ),
  perTrade(
    "structural/trade-quantity",
    "Trade quantity",
    (e) => ({ value: e.qty, vars: { quantity: e.qty } }),
    [4, 2, 6, 1, 3, null, 5],
  ),
  perTrade(
    "structural/trade-notional",
    "Trade notional, linear contract with multiplier 1",
    (e) => ({
      value: e.price * e.qty,
      vars: { price: e.price, quantity: e.qty },
    }),
    [400, 202, 606, 100, 306, null, 520],
  ),
  perTrade(
    "structural/trade-direction",
    "Reported aggressor sign",
    (e) => ({
      value: e.side,
      vars: { source: e.side ? "reported" : "unknown" },
    }),
    [1, 1, -1, 0, 1, null, -1],
  ),
  inferred,
  perTrade(
    "structural/signed-volume",
    "Signed trade volume",
    (e) => ({
      value: e.side ? e.side * e.qty : null,
      vars: { s: e.side, v: e.qty },
    }),
    [4, 2, -6, null, 3, null, -5],
  ),
  perTrade(
    "structural/signed-notional",
    "Signed trade notional",
    (e) => ({
      value: e.side ? e.side * e.price * e.qty : null,
      vars: { s: e.side, p: e.price, v: e.qty },
    }),
    [400, 202, -606, null, 306, null, -520],
  ),
  stream<{ n: number }>(
    "structural/trade-count",
    "Trades since the start of the segment",
    [],
    () => ({ n: 0 }),
    (state, e) => {
      if (e.kind === "gap") return { state: { n: 0 }, value: null, vars: {} };
      const n = state.n + (e.kind === "trade" ? 1 : 0);
      return { state: { n }, value: n, vars: { n } };
    },
    tape,
    [1, 2, 3, 4, 5, null, 1],
  ),
  perBook(
    "structural/best-bid",
    "Best bid price",
    (b) => ({ value: b.bids[0][0], vars: {} }),
    [100, 100, 101, null, 103, 103],
  ),
  perBook(
    "structural/best-ask",
    "Best ask price",
    (b) => ({ value: b.asks[0][0], vars: {} }),
    [101, 101, 102, null, 104, 104],
  ),
  perBook(
    "structural/best-bid-quantity",
    "Best bid quantity",
    (b) => ({ value: b.bids[0][1], vars: {} }),
    [8, 11, 4, null, 5, 3],
  ),
  perBook(
    "structural/best-ask-quantity",
    "Best ask quantity",
    (b) => ({ value: b.asks[0][1], vars: {} }),
    [2, 2, 6, null, 7, 7],
  ),
  perBook(
    "structural/mid-price",
    "Mid-price (ticks)",
    (b) => {
      const t = top(b);
      return { value: (t.pb + t.pa) / 2, vars: { bid: t.pb, ask: t.pa } };
    },
    [100.5, 100.5, 101.5, null, 103.5, 103.5],
  ),
  perBook(
    "structural/absolute-spread",
    "Absolute spread (price units, tick size 1)",
    (b) => {
      const t = top(b);
      return { value: t.pa - t.pb, vars: { bid: t.pb, ask: t.pa } };
    },
    [1, 1, 1, null, 1, 1],
  ),
  perBook(
    "structural/relative-spread",
    "Relative spread",
    (b) => {
      const t = top(b);
      const m = (t.pa + t.pb) / 2;
      return {
        value: (t.pa - t.pb) / m,
        vars: { spread: t.pa - t.pb, mid: m },
      };
    },
    [1 / 100.5, 1 / 100.5, 1 / 101.5, null, 1 / 103.5, 1 / 103.5],
  ),
  perBook(
    "structural/spread-bps",
    "Spread in basis points",
    (b) => {
      const t = top(b);
      const m = (t.pa + t.pb) / 2;
      return {
        value: (1e4 * (t.pa - t.pb)) / m,
        vars: { spread: t.pa - t.pb, mid: m },
      };
    },
    [1e4 / 100.5, 1e4 / 100.5, 1e4 / 101.5, null, 1e4 / 103.5, 1e4 / 103.5],
  ),
  perBook(
    "structural/spread-ticks",
    "Spread in ticks",
    (b) => {
      const t = top(b);
      return {
        value: t.pa - t.pb,
        vars: { "ask ticks": t.pa, "bid ticks": t.pb },
      };
    },
    [1, 1, 1, null, 1, 1],
  ),
  perBook(
    "structural/weighted-mid-price",
    "Weighted mid-price",
    (b) => {
      const t = top(b);
      const q = t.qb + t.qa;
      return {
        value: (t.pa * t.qb + t.pb * t.qa) / q,
        vars: {
          "bid size": t.qb,
          "ask size": t.qa,
          imbalance: (t.qb - t.qa) / q,
        },
      };
    },
    [100.8, 1311 / 13, 101.4, null, 103 + 5 / 12, 103.3],
  ),
  sequence(
    "structural/micro-price",
    "Micro-price adjustment in a two-state symmetric model",
    "q, r, u, d for the high-imbalance state (sum 1)",
    [
      spec(
        "mid",
        "m",
        "Mid-price",
        1,
        100000,
        0.5,
        100.5,
        "ticks",
        "Current mid-price",
        "Shifts the result one for one",
      ),
    ],
    (input, p) => {
      const [q, r, u, d] = input;
      const ok =
        input.length === 4 &&
        input.every((x) => x >= 0) &&
        Math.abs(q + r + u + d - 1) < 1e-9 &&
        1 - q + r > 0;
      if (!ok)
        return {
          value: null,
          vars: { reason: "need four probabilities summing to 1" },
        };
      const g = (u - d) / (1 - q + r);
      return {
        value: p.mid + g,
        vars: {
          "g(high)": g,
          "g(low)": -g,
          "micro-price (low state)": p.mid - g,
        },
      };
    },
    [0.5, 0.1, 0.3, 0.1],
    { mid: 100.5 },
    100.5 + 1 / 3,
  ),
  perBook(
    "structural/top-of-book-depth",
    "Top-of-book depth",
    (b) => {
      const t = top(b);
      return {
        value: t.qb + t.qa,
        vars: { "bid size": t.qb, "ask size": t.qa },
      };
    },
    [10, 13, 10, null, 12, 10],
  ),
  perLevels(
    "structural/multi-level-depth",
    "Depth over L levels, both sides",
    (b, n) => ({
      value: sum(b.bids, n) + sum(b.asks, n),
      vars: { "bid depth": sum(b.bids, n), "ask depth": sum(b.asks, n) },
    }),
    [21, 24, 30, null, 18, 16],
  ),
  perLevels(
    "structural/depth-imbalance",
    "Depth imbalance over L levels",
    (b, n) => {
      const x = sum(b.bids, n),
        y = sum(b.asks, n);
      return {
        value: x + y > 0 ? (x - y) / (x + y) : null,
        vars: { "bid depth": x, "ask depth": y },
      };
    },
    [5 / 21, 8 / 24, 0, null, 0, -2 / 16],
  ),
  perBook(
    "structural/cumulative-depth",
    "Bid depth within x ticks of the mid",
    (b, p) => {
      const m = (b.bids[0][0] + b.asks[0][0]) / 2;
      const within = (side: [number, number][]) =>
        side
          .filter(([price]) => Math.abs(price - m) <= p.distance)
          .reduce((a, [, q]) => a + q, 0);
      const covered = (side: [number, number][]) =>
        Math.abs(side[side.length - 1][0] - m) >= p.distance;
      return covered(b.bids) && covered(b.asks)
        ? {
            value: within(b.bids),
            vars: { mid: m, "ask side": within(b.asks) },
          }
        : {
            value: null,
            vars: { reason: "distance exceeds observed coverage" },
          };
    },
    [13, 16, 15, null, 9, 7],
    [
      spec(
        "distance",
        "x",
        "Distance from mid",
        0.5,
        20,
        0.5,
        1.5,
        "ticks",
        "Half-width of the price band",
        "Includes more levels; beyond the observed ladder the value is undefined",
      ),
    ],
    { distance: 1.5 },
  ),
  perLevels(
    "structural/depth-weighted-price",
    "Depth-weighted bid price over L levels",
    (b, n) => {
      const avg = (side: [number, number][]) =>
        side.slice(0, n).reduce((a, [price, q]) => a + price * q, 0) /
        sum(side, n);
      return { value: avg(b.bids), vars: { "ask side": avg(b.asks) } };
    },
    [1295 / 13, 1595 / 16, 1504 / 15, null, 923 / 9, 717 / 7],
  ),
  perLevels(
    "structural/visible-liquidity",
    "Visible quantity within the top L levels",
    (b, n) => ({
      value: sum(b.bids, n) + sum(b.asks, n),
      vars: { bids: sum(b.bids, n), asks: sum(b.asks, n) },
    }),
    [21, 24, 30, null, 18, 16],
  ),
  transition(
    "structural/liquidity-increase",
    "Observed increases on jointly covered prices",
    "up",
    [null, 3, 4, null, null, 0],
  ),
  transition(
    "structural/liquidity-reduction",
    "Observed reductions on jointly covered prices",
    "down",
    [null, 0, 2, null, null, 2],
  ),
  sequence(
    "structural/open-interest",
    "Open interest as quote notional, linear contract",
    "open interest publications (contracts)",
    [
      spec(
        "multiplier",
        "m",
        "Contract multiplier",
        0.001,
        1000,
        0.001,
        0.01,
        "base units per contract",
        "Size of one contract",
        "Raises notional proportionally",
      ),
      spec(
        "price",
        "p",
        "Mark price",
        1,
        1000000,
        1,
        50000,
        "quote per base",
        "Valuation price",
        "Raises notional with no change in positions",
      ),
    ],
    (input, p) => {
      const oi = last(input);
      return {
        value: oi === null ? null : oi * p.multiplier * p.price,
        vars: { contracts: oi },
        series: input.map((x) => x * p.multiplier * p.price),
      };
    },
    [1000, 1200, 1100],
    { multiplier: 0.01, price: 50000 },
    550000,
  ),
  sequence(
    "structural/open-interest-change",
    "Change between publications",
    "open interest publications (contracts)",
    [],
    (input) => {
      const series = input.map((x, i) => (i ? x - input[i - 1] : null));
      return {
        value: series.length > 1 ? series[series.length - 1] : null,
        vars: { publications: input.length },
        series,
      };
    },
    [1000, 1200, 1100],
    {},
    -100,
  ),
  sequence(
    "structural/funding-rate",
    "Simple annualized funding",
    "settled funding rates, one per interval",
    [
      spec(
        "interval",
        "T",
        "Funding interval",
        1,
        24,
        1,
        8,
        "hours",
        "Time covered by one rate",
        "Lowers the annualized figure for the same rate",
      ),
    ],
    (input, p) => {
      const f = last(input);
      const scale = (24 * 365) / p.interval;
      return {
        value: f === null ? null : f * scale,
        vars: { "last rate": f, "intervals per year": scale },
        series: input.map((x) => x * scale),
      };
    },
    [0.0001, -0.00005],
    { interval: 8 },
    -0.05475,
  ),
  sequence(
    "structural/liquidations",
    "Net liquidated quantity",
    "liquidations: + long position closed, - short position closed",
    [],
    (input) => {
      const long = input.filter((x) => x > 0).reduce((a, b) => a + b, 0);
      const short = -input.filter((x) => x < 0).reduce((a, b) => a + b, 0);
      return {
        value: input.length ? long - short : null,
        vars: { "long liquidated": long, "short liquidated": short },
      };
    },
    [5, 2, -3],
    {},
    4,
  ),
];
