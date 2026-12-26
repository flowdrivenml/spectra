// Market clocks: cumulative activity measures read from one shared event log.
import type { MarketEvent } from "../../sampling/types";
import type { Params, StreamDemo } from "../types";
import { none, param, parts, sequence, sum, mean } from "./geometry-common";

export const clockNames = [
  "all events",
  "trades",
  "book updates",
  "traded volume",
  "notional",
];

/** Increment of clock `code` caused by one event. Never negative. */
export function increment(code: number, e: MarketEvent): number {
  if (e.kind === "trade") {
    if (code === 0 || code === 1) return 1;
    if (code === 3) return e.qty;
    if (code === 4) return e.price * e.qty;
    return 0;
  }
  if (e.kind === "book") return code === 0 || code === 2 ? 1 : 0;
  return 0;
}

export type Log = { start: number; events: MarketEvent[] };

/** Progression of a clock over (from, to]. */
export const progress = (log: Log, code: number, from: number, to: number) =>
  sum(
    log.events
      .filter((e) => e.t > from && e.t <= to)
      .map((e) => increment(code, e)),
  );

type Read = (
  log: Log,
  t: number,
  params: Params,
) => { value: number | null; vars: Record<string, number | string | null> };

const clockParam = (key: string, label: string, value: number) =>
  param(
    key,
    key,
    label,
    value,
    [0, 4, 1],
    "code",
    "0 all events, 1 trades, 2 book updates, 3 volume, 4 notional",
    "selects a different clock",
  );
const window = param(
  "h",
  "h",
  "Window",
  1000,
  [100, 10000, 100],
  "ms",
  "Length of the trailing window (t − h, t]",
  "smooths the estimate and lengthens warm-up",
);
const baseline = param(
  "K",
  "K",
  "Baseline windows",
  2,
  [1, 20, 1],
  "windows",
  "Number of earlier windows forming the baseline",
  "makes the baseline slower and lengthens warm-up",
);

/** The log keeps every event of the current feed segment; a gap starts a new one. */
function stream<S extends Log>(
  id: string,
  title: string,
  params: StreamDemo["params"],
  read: Read,
  example: StreamDemo["example"],
): StreamDemo<S> {
  return {
    kind: "stream",
    id,
    title,
    params,
    init: () => ({ start: 0, events: [] as MarketEvent[] }) as unknown as S,
    step(state, event, p) {
      if (event.kind === "gap") {
        const next = { start: event.t, events: [] } as unknown as S;
        return { state: next, value: null, vars: { reason: "feed gap" } };
      }
      const next = { ...state, events: [...state.events, event] };
      return { state: next, ...read(next, event.t, p) };
    },
    example,
  };
}

const ready = (log: Log, t: number, span: number) => t - log.start >= span;
const warm = { value: null, vars: { reason: "warm-up" } };

export const trade = (t: number, qty: number, price = 100): MarketEvent => ({
  kind: "trade",
  t,
  price,
  qty,
  side: 1,
});
export const book = (t: number, depth = 10): MarketEvent => ({
  kind: "book",
  t,
  bids: [[99, depth]],
  asks: [[101, depth]],
});
export const timer = (t: number): MarketEvent => ({ kind: "timer", t });

/** Shared stream of the clock pages: three windows of one second. */
export const clockEvents: MarketEvent[] = [
  book(200),
  trade(400, 2),
  book(600),
  trade(900, 4),
  timer(1000),
  book(1100),
  trade(1300, 3),
  book(1700),
  timer(2000),
  book(2100),
  book(2200),
  book(2300),
  trade(2500, 1),
  book(2600),
  book(2800),
  timer(3000),
];

/** Values at the events whose indices are listed; null elsewhere. */
const at = (values: Record<number, number>) =>
  clockEvents.map((_, i) => values[i] ?? null);

export function velocity(log: Log, code: number, t: number, h: number) {
  return progress(log, code, t - h, t) / (h / 1000);
}

export function relative(
  log: Log,
  code: number,
  t: number,
  h: number,
  K: number,
) {
  const now = progress(log, code, t - h, t);
  const base = progress(log, code, t - h * (K + 1), t - h) / K;
  return { now, base, rho: base > 0 ? now / base : null };
}

const ratioRead =
  (num: (p: Params) => number, den: (p: Params) => number): Read =>
  (log, t, p) => {
    if (!ready(log, t, p.h)) return warm;
    const a = progress(log, num(p), t - p.h, t);
    const b = progress(log, den(p), t - p.h, t);
    return {
      value: b > 0 ? a / b : null,
      vars: { ΔC_a: a, ΔC_b: b },
    };
  };

const demoActivity = stream(
  "clocks/activity-clock",
  "Cumulative activity clock",
  [clockParam("c", "Clock", 3)],
  (log, _t, p) => {
    const total = sum(log.events.map((e) => increment(p.c, e)));
    return { value: total, vars: { clock: clockNames[p.c], "C(t)": total } };
  },
  {
    events: clockEvents.slice(0, 8),
    params: { c: 3 },
    values: [0, 2, 2, 6, 6, 6, 9, 9],
  },
);

const demoVelocity = stream(
  "clocks/clock-velocity",
  "Clock velocity",
  [clockParam("c", "Clock", 2), window],
  (log, t, p) => {
    if (!ready(log, t, p.h)) return warm;
    const delta = progress(log, p.c, t - p.h, t);
    return {
      value: delta / (p.h / 1000),
      vars: { ΔC: delta, "h (s)": p.h / 1000 },
    };
  },
  {
    events: clockEvents,
    params: { c: 2, h: 1000 },
    values: at({
      4: 2,
      5: 3,
      6: 2,
      7: 2,
      8: 2,
      9: 2,
      10: 3,
      11: 4,
      12: 4,
      13: 5,
      14: 5,
      15: 5,
    }),
  },
);

const demoAcceleration = stream(
  "clocks/clock-acceleration",
  "Clock acceleration",
  [clockParam("c", "Clock", 2), window],
  (log, t, p) => {
    if (!ready(log, t, 2 * p.h)) return warm;
    const now = velocity(log, p.c, t, p.h);
    const before = velocity(log, p.c, t - p.h, p.h);
    return {
      value: (now - before) / (p.h / 1000),
      vars: { "v(t)": now, "v(t−h)": before },
    };
  },
  {
    events: clockEvents,
    params: { c: 2, h: 1000 },
    values: at({
      8: 0,
      9: -1,
      10: 1,
      11: 2,
      12: 2,
      13: 4,
      14: 3,
      15: 3,
    }),
  },
);

const demoRelative = stream(
  "clocks/relative-clock-velocity",
  "Relative clock velocity",
  [clockParam("c", "Clock", 2), window, baseline],
  (log, t, p) => {
    if (!ready(log, t, (p.K + 1) * p.h)) return warm;
    const r = relative(log, p.c, t, p.h, p.K);
    return {
      value: r.rho,
      vars: { ΔC: r.now, "baseline per window": r.base },
    };
  },
  {
    events: clockEvents,
    params: { c: 2, h: 1000, K: 2 },
    values: at({ 15: 2.5 }),
  },
);

const demoRatio = stream(
  "clocks/clock-ratio",
  "Clock ratio",
  [
    clockParam("a", "Numerator clock", 3),
    clockParam("b", "Denominator clock", 1),
    window,
  ],
  ratioRead(
    (p) => p.a,
    (p) => p.b,
  ),
  {
    events: clockEvents,
    params: { a: 3, b: 1, h: 1000 },
    values: at({
      4: 3,
      5: 3,
      6: 3,
      7: 3.5,
      8: 3,
      9: 3,
      10: 3,
      12: 1,
      13: 1,
      14: 1,
      15: 1,
    }),
  },
);

const demoTradeQuote = stream(
  "clocks/trade-to-quote-ratio",
  "Trade-to-quote clock ratio",
  [window],
  ratioRead(
    () => 1,
    () => 2,
  ),
  {
    events: clockEvents,
    params: { h: 1000 },
    values: at({
      4: 1,
      5: 2 / 3,
      6: 1.5,
      7: 1,
      8: 0.5,
      9: 0.5,
      10: 1 / 3,
      11: 0,
      12: 0.25,
      13: 0.2,
      14: 0.2,
      15: 0.2,
    }),
  },
);

const demoVolumeEvent = stream(
  "clocks/volume-to-event-ratio",
  "Volume-to-event clock ratio",
  [window],
  ratioRead(
    () => 3,
    () => 0,
  ),
  {
    events: clockEvents,
    params: { h: 1000 },
    values: at({
      4: 1.5,
      5: 1.2,
      6: 1.8,
      7: 1.75,
      8: 1,
      9: 1,
      10: 0.75,
      11: 0,
      12: 0.2,
      13: 1 / 6,
      14: 1 / 6,
      15: 1 / 6,
    }),
  },
);

const demoDivergence = stream(
  "clocks/activity-divergence",
  "Activity divergence",
  [
    clockParam("a", "Clock a", 2),
    clockParam("b", "Clock b", 3),
    window,
    baseline,
  ],
  (log, t, p) => {
    if (!ready(log, t, (p.K + 1) * p.h)) return warm;
    const a = relative(log, p.a, t, p.h, p.K);
    const b = relative(log, p.b, t, p.h, p.K);
    const value = a.rho && b.rho ? Math.log(a.rho / b.rho) : null;
    return { value, vars: { ρ_a: a.rho, ρ_b: b.rho } };
  },
  {
    events: clockEvents,
    params: { a: 2, b: 3, h: 1000, K: 2 },
    values: at({ 15: Math.log(2.5 / (1 / 4.5)) }),
  },
);

type Regime = Log & { regime: -1 | 0 | 1 };

export const nextRegime = (
  regime: -1 | 0 | 1,
  rho: number,
  u: number,
  exit: number,
): -1 | 0 | 1 => {
  // Fast is entered at u and left below u·exit; slow mirrors it with 1/u.
  if (rho >= u) return 1;
  if (rho <= 1 / u) return -1;
  if (regime === 1 && rho >= u * exit) return 1;
  if (regime === -1 && rho <= 1 / (u * exit)) return -1;
  return 0;
};

const demoRegime: StreamDemo<Regime> = {
  kind: "stream",
  id: "clocks/clock-regime",
  title: "Clock regime with hysteresis",
  params: [
    clockParam("c", "Clock", 2),
    window,
    baseline,
    param(
      "u",
      "u",
      "Entry ratio",
      2,
      [1.1, 10, 0.1],
      "ratio",
      "Enter fast at ρ ≥ u, slow at ρ ≤ 1/u",
      "makes non-normal states rarer",
    ),
    param(
      "x",
      "χ",
      "Exit fraction",
      0.75,
      [0.5, 1, 0.05],
      "ratio",
      "Leave fast below u·χ; u·χ must be at least 1",
      "narrows the hysteresis band",
    ),
  ],
  init: () => ({ start: 0, events: [], regime: 0 }),
  step(state, event, p) {
    if (event.kind === "gap")
      return {
        state: { start: event.t, events: [], regime: 0 },
        value: null,
        vars: { reason: "feed gap" },
      };
    const next: Regime = { ...state, events: [...state.events, event] };
    if (!ready(next, event.t, (p.K + 1) * p.h)) return { state: next, ...warm };
    const r = relative(next, p.c, event.t, p.h, p.K);
    if (r.rho === null || p.u * p.x < 1)
      return { state: next, value: null, vars: { reason: "undefined" } };
    next.regime = nextRegime(state.regime, r.rho, p.u, p.x);
    return { state: next, value: next.regime, vars: { ρ: r.rho } };
  },
  example: {
    events: [...clockEvents, book(3100), timer(3600)],
    params: { c: 2, h: 1000, K: 2, u: 2, x: 0.75 },
    values: [...at({ 15: 1 }), 1, 0],
  },
};

const demoMulti = stream(
  "clocks/multi-clock-state",
  "Multi-clock state vector",
  [window, baseline],
  (log, t, p) => {
    if (!ready(log, t, (p.K + 1) * p.h)) return warm;
    const rho = [1, 2, 3].map((c) => relative(log, c, t, p.h, p.K).rho);
    const vars = {
      "ρ trades": rho[0],
      "ρ book": rho[1],
      "ρ volume": rho[2],
    };
    if (rho.some((r) => !r)) return { value: null, vars };
    const m = rho.map((r) => Math.log(r as number));
    return { value: Math.hypot(...m), vars };
  },
  {
    events: clockEvents,
    params: { h: 1000, K: 2 },
    values: at({
      15: Math.hypot(Math.log(1 / 1.5), Math.log(2.5), Math.log(1 / 4.5)),
    }),
  },
);

/** Total displayed depth of the latest book at or before time t. */
const depthAt = (log: Log, t: number) => {
  for (let i = log.events.length - 1; i >= 0; i--) {
    const e = log.events[i];
    if (e.kind === "book" && e.t <= t)
      return sum([...e.bids, ...e.asks].map((l) => l[1]));
  }
  return null;
};

const demoInstability = stream(
  "clocks/activity-liquidity-instability",
  "Activity–liquidity instability condition",
  [
    window,
    baseline,
    param(
      "qb",
      "θ_b",
      "Book-clock threshold",
      1.5,
      [1, 10, 0.1],
      "ratio",
      "Book clock must exceed this relative velocity",
      "makes the condition stricter",
    ),
    param(
      "qv",
      "θ_v",
      "Volume-clock ceiling",
      1,
      [0, 5, 0.1],
      "ratio",
      "Volume clock must not exceed this relative velocity",
      "makes the condition looser",
    ),
    param(
      "qd",
      "θ_d",
      "Depth ratio ceiling",
      0.8,
      [0, 2, 0.05],
      "ratio",
      "Depth now over depth one window ago",
      "makes the condition looser",
    ),
  ],
  (log, t, p) => {
    if (!ready(log, t, (p.K + 1) * p.h)) return warm;
    const b = relative(log, 2, t, p.h, p.K).rho;
    const v = relative(log, 3, t, p.h, p.K).rho;
    const now = depthAt(log, t);
    const before = depthAt(log, t - p.h);
    if (b === null || v === null || now === null || !before)
      return { value: null, vars: { reason: "undefined" } };
    const q = now / before;
    return {
      value: b >= p.qb && v <= p.qv && q <= p.qd ? 1 : 0,
      vars: { "ρ book": b, "ρ volume": v, "depth ratio": q },
    };
  },
  {
    events: clockEvents.map((e) =>
      e.kind === "book" && e.t >= 2500 ? book(e.t, 6) : e,
    ),
    params: { h: 1000, K: 2, qb: 1.5, qv: 1, qd: 0.8 },
    values: at({ 15: 1 }),
  },
);

const pairsLabel =
  "Increments of clock a, then clock b (same number of intervals)";

const demoSync = sequence(
  "clocks/clock-synchronization",
  "Clock synchronization",
  pairsLabel,
  [],
  (input) => {
    const s = parts(input, 2);
    if (!s || s[0].length < 2)
      return none("need two equal series of length ≥ 2");
    const [x, y] = s;
    const mx = mean(x);
    const my = mean(y);
    const sxy = sum(x.map((v, i) => (v - mx) * (y[i] - my)));
    const sxx = sum(x.map((v) => (v - mx) ** 2));
    const syy = sum(y.map((v) => (v - my) ** 2));
    if (!sxx || !syy) return none("a series is constant");
    return {
      value: sxy / Math.sqrt(sxx * syy),
      vars: { S_xy: sxy, S_xx: sxx, S_yy: syy },
    };
  },
  { input: [2, 4, 6, 8, 10, 30, 20, 40], value: 0.8 },
);

const demoDesync = sequence(
  "clocks/clock-desynchronization",
  "Clock desynchronization (expected-interval gap)",
  pairsLabel,
  [
    param(
      "ma",
      "μ_a",
      "Baseline of clock a",
      4,
      [0.1, 1e6, 0.1],
      "units per interval",
      "Expected increment, estimated on earlier data",
      "reduces progress attributed to a",
    ),
    param(
      "mb",
      "μ_b",
      "Baseline of clock b",
      20,
      [0.1, 1e6, 0.1],
      "units per interval",
      "Expected increment, estimated on earlier data",
      "reduces progress attributed to b",
    ),
  ],
  (input, p) => {
    const s = parts(input, 2);
    if (!s || !(p.ma > 0) || !(p.mb > 0)) return none();
    let gap = 0;
    const series = s[0].map((v, i) => (gap += v / p.ma - s[1][i] / p.mb));
    return { value: gap, vars: { G: gap }, series };
  },
  {
    input: [2, 4, 6, 8, 10, 30, 20, 40],
    params: { ma: 4, mb: 25 },
    value: 1,
  },
);

export const clockDemos = [
  demoActivity,
  demoVelocity,
  demoAcceleration,
  demoRelative,
  demoRatio,
  demoTradeQuote,
  demoVolumeEvent,
  demoDivergence,
  demoRegime,
  demoMulti,
  demoInstability,
  demoSync,
  demoDesync,
];
