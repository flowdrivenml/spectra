// Demonstration code for the impact pages (and, via ./toxicity, the toxicity
// pages). Prices are integer ticks; mids may be half ticks.
import type { MarketEvent, ParamSpec } from "../../sampling/types";
import type { Demo, Params, SequenceDemo, StreamDemo } from "../types";
import { demos as toxicity } from "./toxicity";
import { markoutDemo, maturing } from "./markout";
import { book, num, timer, trade } from "./impact-common";

/** Bar state shared by the estimators that update once per closed bar. */
type BarState<E> = {
  mid: number | null;
  prevMid: number | null;
  flow: number;
  sqrtFlow: number;
  notional: number;
  est: E;
};
type Bar = {
  x: number;
  y: number;
  r: number;
  sqrtFlow: number;
  notional: number;
  simple: number;
};

/** A timer event closes a bar. A gap breaks the price-change chain. */
function barDemo<E>(
  spec: Pick<StreamDemo, "id" | "title" | "params" | "example">,
  create: () => E,
  update: (est: E, bar: Bar, p: Params) => E,
  read: (
    est: E,
    p: Params,
  ) => { value: number | null; vars: Record<string, number | string | null> },
  onGap: (est: E) => E,
): StreamDemo<BarState<E>> {
  const zero = { flow: 0, sqrtFlow: 0, notional: 0 };
  return {
    ...spec,
    kind: "stream",
    init: () => ({ mid: null, prevMid: null, ...zero, est: create() }),
    step(state, e, p) {
      let s = state;
      if (e.kind === "book" && e.bids.length && e.asks.length)
        s = { ...s, mid: (e.bids[0][0] + e.asks[0][0]) / 2 };
      else if (e.kind === "trade")
        s = {
          ...s,
          flow: s.flow + e.side * e.qty,
          sqrtFlow: s.sqrtFlow + e.side * Math.sqrt(e.price * e.qty),
          notional: s.notional + e.price * e.qty,
        };
      else if (e.kind === "gap")
        s = { mid: null, prevMid: null, ...zero, est: onGap(s.est) };
      else if (e.kind === "timer") {
        let est = s.est;
        if (s.mid !== null && s.prevMid !== null)
          est = update(
            est,
            {
              x: s.flow,
              y: s.mid - s.prevMid,
              r: Math.log(s.mid / s.prevMid),
              sqrtFlow: s.sqrtFlow,
              notional: s.notional,
              simple: s.mid / s.prevMid - 1,
            },
            p,
          );
        s = { mid: s.mid, prevMid: s.mid, ...zero, est };
      }
      return { state: s, ...read(s.est, p) };
    },
  };
}

const window_: ParamSpec = num("W", "W", "Window", "bars", 2, 500, 3, true);
const halfLife = (unit: string, def: number): ParamSpec =>
  num("h", "h", "Half-life", unit, 0.25, 10000, def);

/** Bars with mids 101, 103, 102, 104 and signed volumes +10, -5, +5. */
const kyleEvents: MarketEvent[] = [
  book(0, 100),
  timer(1),
  trade(2, 102, 10, 1),
  book(3, 102),
  timer(4),
  trade(5, 102, 5, -1),
  book(6, 101),
  timer(7),
  trade(8, 103, 5, 1),
  book(9, 103),
  timer(10),
];
/** Values hold between bar closes. */
const held = (events: MarketEvent[], closes: (number | null)[]) => {
  let k = -1;
  return events.map((e) => {
    if (e.kind === "timer") k++;
    return k < 0 ? null : closes[k];
  });
};

type Pairs = [number, number][];
export function slope(pairs: Pairs, intercept: boolean): number | null {
  const n = pairs.length;
  if (n < (intercept ? 2 : 1)) return null;
  let sx = 0,
    sy = 0,
    sxx = 0,
    sxy = 0;
  for (const [x, y] of pairs) {
    sx += x;
    sy += y;
    sxx += x * x;
    sxy += x * y;
  }
  const den = intercept ? sxx - (sx * sx) / n : sxx;
  const top = intercept ? sxy - (sx * sy) / n : sxy;
  // Relative variance guard: a constant regressor gives no slope.
  return den > 1e-12 * sxx ? top / den : null;
}

const rolling = barDemo<Pairs>(
  {
    id: "impact/rolling-kyle-lambda",
    title: "Rolling Kyle slope over bar closes (timer closes a bar)",
    params: [
      window_,
      num(
        "intercept",
        "c",
        "Fit an intercept (1) or not (0)",
        "flag",
        0,
        1,
        1,
        true,
      ),
    ],
    example: {
      events: kyleEvents,
      params: { W: 3, intercept: 1 },
      values: held(kyleEvents, [null, null, 0.2, 3 / 14]),
    },
  },
  () => [],
  (w, b, p) => [...w, [b.x, b.y] as [number, number]].slice(-p.W),
  (w, p) => ({
    value: slope(w, p.intercept === 1),
    vars: {
      n: w.length,
      "sum x": w.reduce((a, [x]) => a + x, 0),
      "sum y": w.reduce((a, [, y]) => a + y, 0),
      "sum x^2": w.reduce((a, [x]) => a + x * x, 0),
      "sum xy": w.reduce((a, [x, y]) => a + x * y, 0),
    },
  }),
  () => [],
);

type Rls = {
  beta: number[];
  P: number[][];
  lags: number[];
  n: number;
  e: number | null;
};
/** Exponentially weighted recursive least squares, one observation. */
export function rls(
  state: { beta: number[]; P: number[][] },
  x: number[],
  y: number,
  rho: number,
) {
  const Px = state.P.map((row) => row.reduce((a, v, j) => a + v * x[j], 0));
  const den = rho + x.reduce((a, v, i) => a + v * Px[i], 0);
  const e = y - x.reduce((a, v, i) => a + v * state.beta[i], 0);
  const beta = state.beta.map((b, i) => b + (Px[i] / den) * e);
  const P = state.P.map((row, i) =>
    row.map((v, j) => (v - (Px[i] * Px[j]) / den) / rho),
  );
  return { beta, P, e };
}
const prior = (d: number, gamma: number) => ({
  beta: Array<number>(d).fill(0),
  P: Array.from({ length: d }, (_, i) =>
    Array.from({ length: d }, (_, j) => (i === j ? gamma : 0)),
  ),
});
const gammaSpec = num(
  "gamma",
  "γ",
  "Initial covariance",
  "1/regressor²",
  1e-6,
  1e6,
  1,
);

const recursive = barDemo<{ beta: number[]; P: number[][] } | null>(
  {
    id: "impact/recursive-kyle-lambda",
    title: "Recursive Kyle slope with forgetting",
    params: [halfLife("bars", 1), gammaSpec],
    example: {
      events: kyleEvents,
      params: { h: 1, gamma: 1 },
      values: held(kyleEvents, [null, 20 / 100.5, 15 / 75.25, 17.5 / 62.625]),
    },
  },
  () => null,
  (s, b, p) => rls(s ?? prior(1, p.gamma), [b.x], b.y, 2 ** (-1 / p.h)),
  (s) => ({
    value: s ? s.beta[0] : null,
    vars: { P: s ? s.P[0][0] : null },
  }),
  (s) => s,
);

const hasbrouck = barDemo<Rls | null>(
  {
    id: "impact/hasbrouck-lambda",
    title: "Signed square-root flow impact with return lags",
    params: [
      num("L", "L", "Return lags", "bars", 0, 3, 0, true),
      halfLife("bars", 1),
      gammaSpec,
    ],
    example: {
      events: kyleEvents,
      params: { L: 0, h: 1, gamma: 1 },
      // L = 0: beta = b/J with J0 = 1/gamma, evaluated directly.
      values: held(
        kyleEvents,
        (() => {
          const bars = [
            [Math.sqrt(1020), Math.log(103 / 101)],
            [-Math.sqrt(510), Math.log(102 / 103)],
            [Math.sqrt(515), Math.log(104 / 102)],
          ];
          let J = 1,
            b = 0;
          return [
            null,
            ...bars.map(([q, r]) => {
              J = 0.5 * J + q * q;
              b = 0.5 * b + q * r;
              return b / J;
            }),
          ];
        })(),
      ),
    },
  },
  () => null,
  (s, bar, p) => {
    const L = p.L;
    const state = s ?? { ...prior(1 + L, p.gamma), lags: [], n: 0, e: null };
    const lags = [bar.r, ...state.lags].slice(0, L);
    // No update until L returns of the current segment are available.
    if (state.lags.length < L) return { ...state, lags };
    const u = rls(state, [bar.sqrtFlow, ...state.lags], bar.r, 2 ** (-1 / p.h));
    return { ...u, lags, n: state.n + 1 };
  },
  (s) => ({
    value: s && s.n ? s.beta[0] : null,
    vars: { updates: s?.n ?? 0, "prediction error": s?.e ?? null },
  }),
  (s) => (s ? { ...s, lags: [] } : null),
);

const amihud = barDemo<number[]>(
  {
    id: "impact/amihud-illiquidity",
    title: "Amihud ratio over bars, scaled by one million",
    params: [window_],
    example: {
      events: [
        book(0, 99),
        timer(1),
        trade(2, 100, 10, 1),
        book(3, 101),
        timer(4),
        trade(5, 102, 10, -1),
        timer(6),
        timer(7),
      ],
      params: { W: 3 },
      values: [null, null, null, null, 20, 20, 10, 10],
    },
  },
  () => [],
  // A bar with no traded notional has no ratio and is left out.
  (w, b, p) =>
    b.notional > 0 ? [...w, Math.abs(b.simple) / b.notional].slice(-p.W) : w,
  (w) => ({
    value: w.length ? (1e6 * w.reduce((a, v) => a + v, 0)) / w.length : null,
    vars: { "bars used": w.length },
  }),
  () => [],
);

type Universal = { last: number | null; myx: number; mxx: number; n: number };
const universal: StreamDemo<Universal> = {
  id: "impact/universal-response",
  kind: "stream",
  title: "Universal response with signed trade volume as the driver",
  params: [
    halfLife("trades", 1),
    num("log", "ℓ", "Price as log (1) or ticks (0)", "flag", 0, 1, 0, true),
  ],
  init: () => ({ last: null, myx: 0, mxx: 0, n: 0 }),
  step(s, e, p) {
    let next = s;
    if (e.kind === "gap") next = { ...s, last: null };
    else if (e.kind === "trade") {
      const y = p.log ? Math.log(e.price) : e.price;
      if (s.last === null) next = { ...s, last: y };
      else {
        const a = 1 - 2 ** (-1 / p.h);
        const u = e.side * e.qty;
        next = {
          last: y,
          myx: (1 - a) * s.myx + a * (y - s.last) * u,
          mxx: (1 - a) * s.mxx + a * u * u,
          n: s.n + 1,
        };
      }
    }
    return {
      state: next,
      value: next.mxx > 0 ? next.myx / next.mxx : null,
      vars: { m_yx: next.myx, m_xx: next.mxx, observations: next.n },
    };
  },
  example: {
    events: [
      trade(0, 100, 1, 1),
      trade(1, 101, 2, 1),
      trade(2, 100, 2, -1),
      trade(3, 102, 1, 1),
    ],
    params: { h: 1, log: 0 },
    values: [null, 0.5, 0.5, 0.875],
  },
};

type Resp = {
  mid: number | null;
  queue: [number, number][];
  sum: number;
  n: number;
};
const response: StreamDemo<Resp> = {
  id: "impact/response-function",
  kind: "stream",
  title: "Price response at a lag counted in trades",
  params: [num("lag", "ℓ", "Lag", "trades", 1, 1000, 1, true)],
  init: () => ({ mid: null, queue: [], sum: 0, n: 0 }),
  step(s, e, p) {
    let next = s;
    if (e.kind === "book" && e.bids.length && e.asks.length)
      next = { ...s, mid: (e.bids[0][0] + e.asks[0][0]) / 2 };
    else if (e.kind === "gap") next = { ...s, mid: null, queue: [] };
    else if (e.kind === "trade" && s.mid !== null) {
      const queue: [number, number][] = [...s.queue, [e.side, s.mid]];
      let { sum, n } = s;
      if (queue.length > p.lag) {
        const [sign, mid] = queue.shift()!;
        if (sign !== 0) {
          sum += sign * (s.mid - mid);
          n++;
        }
      }
      next = { mid: s.mid, queue, sum, n };
    }
    return {
      state: next,
      value: next.n ? next.sum / next.n : null,
      vars: { pairs: next.n, sum: next.sum },
    };
  },
  example: {
    events: [
      book(0, 100),
      trade(1, 102, 1, 1),
      book(2, 101),
      trade(3, 103, 1, 1),
      book(4, 100),
      trade(5, 100, 1, -1),
      book(6, 99),
      trade(7, 101, 1, 1),
    ],
    params: { lag: 1 },
    values: [null, null, null, 1, 1, 0, 0, 1 / 3],
  },
};

type Immediate = {
  mid: number | null;
  before: number | null;
  net: number;
  last: number | null;
};
const immediate: StreamDemo<Immediate> = {
  id: "impact/immediate-impact",
  kind: "stream",
  title: "Signed mid change at the first book update after trading",
  params: [],
  init: () => ({ mid: null, before: null, net: 0, last: null }),
  step(s, e) {
    let next = s;
    if (e.kind === "gap")
      next = { mid: null, before: null, net: 0, last: s.last };
    else if (e.kind === "trade" && s.mid !== null)
      next = { ...s, before: s.before ?? s.mid, net: s.net + e.side * e.qty };
    else if (e.kind === "book" && e.bids.length && e.asks.length) {
      const mid = (e.bids[0][0] + e.asks[0][0]) / 2;
      const last =
        s.before !== null && s.net !== 0
          ? Math.sign(s.net) * (mid - s.before)
          : s.last;
      next = { mid, before: null, net: 0, last };
    }
    return {
      state: next,
      value: next.last,
      vars: { "mid before": next.before, "net signed quantity": next.net },
    };
  },
  example: {
    events: [
      book(0, 100),
      trade(1, 102, 5, 1),
      trade(1, 102, 3, 1),
      book(2, 101),
      trade(3, 101, 4, -1),
      book(4, 100),
    ],
    params: {},
    values: [null, null, null, 1, 1, 1],
  },
};

const tau = (key: string, symbol: string, def: number) =>
  num(key, symbol, "Horizon", "ms", 1, 3600000, def, true);

/** Mid rises after a buy and falls after a sell. */
const horizonEvents: MarketEvent[] = [
  book(0, 100),
  trade(1, 102, 5, 1),
  book(5, 102),
  trade(8, 102, 15, -1),
  book(15, 101),
  timer(30),
];

const delayed = markoutDemo(
  "impact/delayed-impact",
  "Mean signed mid change after a fixed horizon",
  [tau("tau", "τ", 10)],
  (x, mid) => x.side * (mid - x.mid0),
  {
    events: horizonEvents,
    params: { tau: 10 },
    values: [null, null, null, null, 2, 1.5],
  },
);
const temporary = markoutDemo(
  "impact/temporary-impact",
  "Mean realized half-spread: the part of the cost that reverts",
  [tau("tau", "τ", 10)],
  (x, mid) => x.side * (x.price - mid),
  {
    events: horizonEvents,
    params: { tau: 10 },
    values: [null, null, null, null, -1, -0.5],
  },
);

type Two = { a: ReturnType<typeof maturing>; b: ReturnType<typeof maturing> };
const permanent: StreamDemo<Two> = {
  id: "impact/permanent-impact",
  kind: "stream",
  title: "Impact at a long horizon and its change from a shorter one",
  params: [tau("tau1", "τ₁", 5), tau("tau2", "τ₂", 10)],
  init: () => ({ a: maturing(), b: maturing() }),
  step(s, e, p) {
    const v = (x: { side: number; mid0: number }, mid: number) =>
      x.side * (mid - x.mid0);
    const state = { a: s.a.next(e, p.tau1, v), b: s.b.next(e, p.tau2, v) };
    const m1 = state.a.mean(),
      m2 = state.b.mean();
    return {
      state,
      value: m2,
      vars: {
        "impact at tau1": m1,
        "impact at tau2": m2,
        "tau2 minus tau1": m1 === null || m2 === null ? null : m2 - m1,
      },
    };
  },
  example: {
    events: horizonEvents,
    params: { tau1: 5, tau2: 10 },
    values: [null, null, null, null, 2, 1.5],
  },
};

const rows = (input: number[], width: number) =>
  Array.from({ length: Math.floor(input.length / width) }, (_, i) =>
    input.slice(i * width, (i + 1) * width),
  );

function sequence(
  id: string,
  title: string,
  inputLabel: string,
  params: ParamSpec[],
  compute: SequenceDemo["compute"],
  input: number[],
  p: Params,
  value: number | null,
): SequenceDemo {
  return {
    id,
    title,
    inputLabel,
    params,
    compute,
    kind: "sequence",
    example: { input, params: p, value },
  };
}

const depthNormalized = sequence(
  "impact/depth-normalized-impact",
  "Impact per unit of flow relative to depth",
  "Triples: signed flow, average depth, mid change",
  [],
  (input) => {
    const pairs = rows(input, 3)
      .filter(([, d]) => d > 0)
      .map(([x, d, y]) => [x / d, y] as [number, number]);
    return {
      value: slope(pairs, false),
      vars: { rows: pairs.length },
      series: pairs.map(([z]) => z),
    };
  },
  [10, 5, 2, -10, 20, -0.5],
  {},
  1,
);

const asymmetry = sequence(
  "impact/impact-asymmetry",
  "Separate slopes for net buying and net selling",
  "Pairs: signed flow, mid change",
  [],
  (input) => {
    const pairs = rows(input, 2) as Pairs;
    const up = slope(
      pairs.filter(([x]) => x > 0),
      false,
    );
    const down = slope(
      pairs.filter(([x]) => x < 0),
      false,
    );
    const sum = up === null || down === null ? 0 : up + down;
    return {
      value: up !== null && down !== null && sum > 0 ? (up - down) / sum : null,
      vars: { "buy slope": up, "sell slope": down },
    };
  },
  [10, 3, 5, 1.5, -10, -1, -5, -0.5],
  {},
  0.5,
);

const bySize = sequence(
  "impact/impact-by-trade-size",
  "Mean markout of large trades minus small trades",
  "Pairs: trade size, signed markout",
  [num("edge", "q*", "Large from", "units", 0, 1e9, 10)],
  (input, p) => {
    const pairs = rows(input, 2);
    const mean = (v: number[][]) =>
      v.length ? v.reduce((a, [, m]) => a + m, 0) / v.length : null;
    const small = mean(pairs.filter(([q]) => q < p.edge));
    const large = mean(pairs.filter(([q]) => q >= p.edge));
    return {
      value: small === null || large === null ? null : large - small,
      vars: { "small mean": small, "large mean": large },
    };
  },
  [2, 1, 4, 0, 20, 3, 40, 2],
  { edge: 10 },
  2,
);

const flowResponse = sequence(
  "impact/order-flow-response",
  "Slope of mid change on order flow imbalance",
  "Pairs: OFI, mid change",
  [],
  (input) => {
    const pairs = rows(input, 2) as Pairs;
    return { value: slope(pairs, true), vars: { n: pairs.length } };
  },
  [10, 2, -10, -1, 0, 0.5],
  {},
  0.15,
);

const adjusted = sequence(
  "impact/liquidity-adjusted-response",
  "Response in half-spreads per unit of depth-scaled flow",
  "Quadruples: signed flow, depth, spread, mid change",
  [],
  (input) => {
    const pairs = rows(input, 4)
      .filter(([, d, s]) => d > 0 && s > 0)
      .map(([x, d, s, dm]) => [x / d, (2 * dm) / s] as [number, number]);
    return { value: slope(pairs, false), vars: { rows: pairs.length } };
  },
  [10, 5, 2, 2, -10, 20, 1, -0.25],
  {},
  1,
);

const coef = (key: string, symbol: string, def: number) =>
  num(key, symbol, `Coefficient ${symbol}`, "model", -0.9, 0.9, def);
const varImpact = sequence(
  "impact/var-price-impact",
  "Cumulative quote revision implied by a one-lag VAR",
  "Flow innovations, one per trade",
  [
    coef("a", "a", 0.2),
    coef("b0", "b₀", 0.5),
    coef("b1", "b₁", 0.1),
    coef("c", "c", -0.1),
    coef("d", "d", 0.4),
  ],
  (input, p) => {
    let r = 0,
      x = 0,
      sum = 0;
    const series = input.map((v) => {
      const xNew = p.c * r + p.d * x + v;
      const rNew = p.a * r + p.b0 * xNew + p.b1 * x;
      [r, x] = [rNew, xNew];
      return (sum += r);
    });
    return {
      value: input.length ? sum : null,
      vars: { "last revision": r, "last flow": x },
      series,
    };
  },
  [1, 0, 0],
  { a: 0.2, b0: 0.5, b1: 0.1, c: -0.1, d: 0.4 },
  1.03625,
);

export const demos: Demo[] = [
  rolling,
  recursive,
  hasbrouck,
  amihud,
  universal,
  response,
  immediate,
  delayed,
  temporary,
  permanent,
  depthNormalized,
  asymmetry,
  bySize,
  flowResponse,
  adjusted,
  varImpact,
  ...toxicity,
];
