// Demonstrations for features/order-flow/*.
import type { Demo, Params } from "../types";
import {
  books,
  sequence,
  spec,
  stream,
  tape,
  valid,
  type BookEvent,
} from "./orderflow-common";

type Flow = {
  buy: number;
  sell: number;
  unknown: number;
  nb: number;
  ns: number;
  trades: number;
  first: number | null;
  last: number | null;
  path: number;
};
const empty: Flow = {
  buy: 0,
  sell: 0,
  unknown: 0,
  nb: 0,
  ns: 0,
  trades: 0,
  first: null,
  last: null,
  path: 0,
};

/** Sums over the current feed segment; a gap starts a new one. */
const flow = (
  id: string,
  title: string,
  read: (f: Flow) => number | null,
  values: (number | null)[],
) =>
  stream<Flow>(
    id,
    title,
    [],
    () => empty,
    (state, e) => {
      if (e.kind === "gap") return { state: empty, value: null, vars: {} };
      let f = state;
      if (e.kind === "trade") {
        f = {
          buy: f.buy + (e.side === 1 ? e.qty : 0),
          sell: f.sell + (e.side === -1 ? e.qty : 0),
          unknown: f.unknown + (e.side === 0 ? e.qty : 0),
          nb: f.nb + (e.side === 1 ? 1 : 0),
          ns: f.ns + (e.side === -1 ? 1 : 0),
          trades: f.trades + 1,
          first: f.first ?? e.price,
          last: e.price,
          path: f.path + (f.last === null ? 0 : Math.abs(e.price - f.last)),
        };
      }
      return {
        state: f,
        value: f.trades ? read(f) : null,
        vars: {
          B: f.buy,
          S: f.sell,
          U: f.unknown,
          "buy trades": f.nb,
          "sell trades": f.ns,
        },
      };
    },
    tape,
    values,
  );

const ratio = (a: number, b: number) => (b > 0 ? a / b : null);
const imbalance = (f: Flow) => ratio(f.buy - f.sell, f.buy + f.sell);

/** Signed contribution of one rank between two books (Cont, Kukanov and Stoikov). */
export function contribution(a: BookEvent, b: BookEvent, m: number): number {
  const [pb0, qb0] = a.bids[m],
    [pa0, qa0] = a.asks[m];
  const [pb1, qb1] = b.bids[m],
    [pa1, qa1] = b.asks[m];
  return (
    (pb1 >= pb0 ? qb1 : 0) -
    (pb1 <= pb0 ? qb0 : 0) -
    (pa1 <= pa0 ? qa1 : 0) +
    (pa1 >= pa0 ? qa0 : 0)
  );
}

type Ofi = { book: BookEvent | null; sums: number[] };

const ofi = (
  id: string,
  title: string,
  params: ReturnType<typeof spec>[],
  ranks: (p: Params) => number,
  read: (sums: number[], p: Params) => number,
  values: (number | null)[],
  exampleParams: Params,
) =>
  stream<Ofi>(
    id,
    title,
    params,
    () => ({ book: null, sums: [] }),
    (state, e, p) => {
      if (e.kind === "gap")
        return { state: { book: null, sums: [] }, value: null, vars: {} };
      const value = () => (state.sums.length ? read(state.sums, p) : null);
      if (e.kind !== "book") return { state, value: value(), vars: {} };
      const n = ranks(p);
      // An unusable book breaks the chain: the next one has no predecessor.
      if (!valid(e) || e.bids.length < n || e.asks.length < n)
        return {
          state: { book: null, sums: [] },
          value: null,
          vars: { reason: "invalid or incomplete book" },
        };
      if (!state.book)
        return { state: { book: e, sums: [] }, value: null, vars: {} };
      const prev = state.book;
      const step = Array.from({ length: n }, (_, m) =>
        contribution(prev, e, m),
      );
      const sums = step.map((x, m) => (state.sums[m] ?? 0) + x);
      return {
        state: { book: e, sums },
        value: read(sums, p),
        vars: {
          "contribution by level": step.join(", "),
          "OFI by level": sums.join(", "),
        },
      };
    },
    books,
    values,
    exampleParams,
  );

const M = spec(
  "levels",
  "M",
  "Levels",
  1,
  10,
  1,
  3,
  "levels",
  "Number of ranks included",
  "Adds contributions from deeper ranks",
);

const halfLife = spec(
  "h",
  "h",
  "Half-life",
  0.25,
  1000,
  0.25,
  2,
  "events",
  "Events for an old weight to halve",
  "Longer memory, slower response",
);

const signs = (input: number[]) => input.map((x) => Math.sign(x));

/** EWMA of a series from zero, with the weight 1 - 2^(-1/h). */
export function ewmaSeries(input: number[], h: number) {
  const a = 1 - 2 ** (-1 / h);
  let y = 0;
  return input.map((x) => (y = (1 - a) * y + a * x));
}

/** Contraction and reversal of the previous pressure, both relative to it. */
export function exhaustion(prev: number, next: number) {
  if (prev === 0) return { contraction: null, reversal: null, original: null };
  const along = Math.sign(prev) * next;
  return {
    contraction: Math.min(1, Math.max(0, 1 - along / Math.abs(prev))),
    reversal: Math.max(0, -along) / Math.abs(prev),
    original: Math.max(0, (prev - next) / Math.abs(prev)),
  };
}

/** Weighted lag-k correlation over explicit pairs, weights (1-a)^age. */
export function lagCorrelation(x: number[], k: number, h: number) {
  const a = 1 - 2 ** (-1 / h);
  let w = 0,
    sx = 0,
    sy = 0,
    xx = 0,
    yy = 0,
    xy = 0;
  for (let t = k; t < x.length; t++) {
    const u = x[t],
      v = x[t - k],
      d = 1 - a;
    w = d * w + 1;
    sx = d * sx + u;
    sy = d * sy + v;
    xx = d * xx + u * u;
    yy = d * yy + v * v;
    xy = d * xy + u * v;
  }
  if (x.length - k < 2) return null;
  const vx = xx / w - (sx / w) ** 2,
    vy = yy / w - (sy / w) ** 2;
  if (vx <= 1e-12 || vy <= 1e-12) return null;
  return Math.max(
    -1,
    Math.min(1, (xy / w - (sx / w) * (sy / w)) / Math.sqrt(vx * vy)),
  );
}

/** The recursion printed in the original draft, kept to show where it fails. */
export function draftCorrelation(x: number[], k: number, h: number) {
  const a = 1 - 2 ** (-1 / h);
  let mu = 0,
    m2 = 0,
    c = 0;
  x.forEach((v, t) => {
    mu = (1 - a) * mu + a * v;
    m2 = (1 - a) * m2 + a * v * v;
    if (t >= k) c = (1 - a) * c + a * v * x[t - k];
  });
  return (c - mu * mu) / Math.max(1e-12, m2 - mu * mu);
}

const positive = (input: number[]) => input.filter((x) => x > 0);

export function moments(x: number[]) {
  const n = x.length;
  if (!n) return null;
  const mean = x.reduce((a, b) => a + b, 0) / n;
  const central = (p: number) => x.reduce((a, b) => a + (b - mean) ** p, 0) / n;
  const variance = central(2);
  return {
    n,
    mean,
    variance,
    skewness: variance > 0 ? central(3) / variance ** 1.5 : null,
    kurtosis: variance > 0 ? central(4) / variance ** 2 : null,
  };
}

/** Nearest-rank quantile: the ceil(q n)-th smallest value. */
export function quantile(x: number[], q: number) {
  if (!x.length) return null;
  const sorted = [...x].sort((a, b) => a - b);
  return sorted[Math.max(1, Math.ceil(q * x.length - 1e-9)) - 1];
}

const window = spec(
  "n",
  "N",
  "Window",
  1,
  10000,
  1,
  100,
  "trades",
  "Most recent trades kept",
  "Smoother estimate that reacts later",
);

export const flowDemos: Demo[] = [
  flow("order-flow/buy-volume", "Buyer-initiated volume", (f) => f.buy, [
    4,
    6,
    6,
    6,
    9,
    null,
    0,
  ]),
  flow("order-flow/sell-volume", "Seller-initiated volume", (f) => f.sell, [
    0,
    0,
    6,
    6,
    6,
    null,
    5,
  ]),
  flow(
    "order-flow/trade-imbalance",
    "Buy trades minus sell trades",
    (f) => f.nb - f.ns,
    [1, 2, 1, 1, 2, null, -1],
  ),
  flow("order-flow/volume-delta", "Volume delta", (f) => f.buy - f.sell, [
    4,
    6,
    0,
    0,
    3,
    null,
    -5,
  ]),
  stream<{ c: number; n: number }>(
    "order-flow/cumulative-volume-delta",
    "Cumulative volume delta, restarted at each segment",
    [],
    () => ({ c: 0, n: 0 }),
    (state, e) => {
      if (e.kind === "gap")
        return { state: { c: 0, n: 0 }, value: null, vars: {} };
      const s =
        e.kind === "trade"
          ? { c: state.c + e.side * e.qty, n: state.n + 1 }
          : state;
      return {
        state: s,
        value: s.n ? s.c : null,
        vars: { "trades since anchor": s.n },
      };
    },
    tape,
    [4, 6, 0, 0, 3, null, -5],
  ),
  flow(
    "order-flow/absolute-volume-delta",
    "Absolute volume delta",
    (f) => Math.abs(f.buy - f.sell),
    [4, 6, 0, 0, 3, null, 5],
  ),
  flow(
    "order-flow/normalized-trade-imbalance",
    "Volume imbalance over classified trades",
    imbalance,
    [1, 1, 0, 0, 0.2, null, -1],
  ),
  ofi(
    "order-flow/order-flow-imbalance",
    "Best-quote order flow imbalance",
    [],
    () => 1,
    (s) => s[0],
    [null, 3, 9, null, null, -2],
    {},
  ),
  ofi(
    "order-flow/multi-level-order-flow-imbalance",
    "Order flow imbalance at rank M",
    [M],
    (p) => p.levels,
    (s) => s[s.length - 1],
    [null, 0, 17, null, null, 0],
    { levels: 2 },
  ),
  ofi(
    "order-flow/generalized-order-flow-imbalance",
    "Rank-weighted order flow imbalance",
    [
      M,
      spec(
        "decay",
        "λ",
        "Rank weight decay",
        0,
        1,
        0.05,
        0.5,
        "ratio",
        "Weight of rank m is λ to the power m-1",
        "Gives deeper ranks more influence",
      ),
    ],
    (p) => p.levels,
    (s, p) => s.reduce((a, x, m) => a + p.decay ** m * x, 0),
    [null, 3, 17.5, null, null, -2],
    { levels: 2, decay: 0.5 },
  ),
  sequence(
    "order-flow/integrated-order-flow-imbalance",
    "Projection of three per-level imbalances",
    "raw OFI at levels 1, 2, 3",
    [
      spec(
        "depth",
        "Q",
        "Average depth",
        0.001,
        1000000,
        0.001,
        10,
        "quantity",
        "Scale fitted on the past window",
        "Shrinks the output",
      ),
      spec(
        "w1",
        "w1",
        "Loading 1",
        -1,
        1,
        0.05,
        0.6,
        "none",
        "Weight of level 1 from a previous fit",
        "Emphasizes the touch",
      ),
      spec(
        "w2",
        "w2",
        "Loading 2",
        -1,
        1,
        0.05,
        0.6,
        "none",
        "Weight of level 2",
        "Emphasizes level 2",
      ),
      spec(
        "w3",
        "w3",
        "Loading 3",
        -1,
        1,
        0.05,
        0.4,
        "none",
        "Weight of level 3",
        "Emphasizes level 3",
      ),
    ],
    (input, p) => {
      const w = [p.w1, p.w2, p.w3];
      const l1 = w.reduce((a, x) => a + Math.abs(x), 0);
      if (input.length !== 3 || l1 === 0 || p.depth <= 0)
        return {
          value: null,
          vars: { reason: "need three values and a non-zero loading" },
        };
      const scaled = input.map((x) => x / p.depth);
      return {
        value: scaled.reduce((a, x, i) => a + w[i] * x, 0) / l1,
        vars: { "scaled OFI": scaled.join(", "), "L1 norm": l1 },
      };
    },
    [9, 11, -5],
    { depth: 10, w1: 0.6, w2: 0.6, w3: 0.4 },
    0.625,
  ),
  stream<{ y: number; flow: number }>(
    "order-flow/flow-asymmetry",
    "Flow-clocked asymmetry of buy and sell volume",
    [
      spec(
        "tau",
        "τ",
        "Flow half-life",
        0.001,
        1000000,
        0.001,
        6,
        "quantity",
        "Traded quantity that halves old weight",
        "Longer memory",
      ),
    ],
    () => ({ y: 0, flow: 0 }),
    (state, e, p) => {
      if (e.kind === "gap")
        return { state: { y: 0, flow: 0 }, value: null, vars: {} };
      if (e.kind !== "trade" || e.side === 0)
        return {
          state,
          value: state.flow ? state.y : null,
          vars: { skipped: "no classified flow" },
        };
      const alpha = 1 - 2 ** (-e.qty / p.tau);
      const y = (1 - alpha) * state.y + alpha * e.side;
      return {
        state: { y, flow: state.flow + e.qty },
        value: y,
        vars: {
          i: e.side,
          "flow ΔF": e.qty,
          alpha,
          "seed weight": 2 ** (-(state.flow + e.qty) / p.tau),
        },
      };
    },
    tape,
    [
      1 - 2 ** (-4 / 6),
      0.5,
      -0.25,
      -0.25,
      -0.25 * 2 ** -0.5 + (1 - 2 ** -0.5),
      null,
      -(1 - 2 ** (-5 / 6)),
    ],
    { tau: 6 },
  ),
  sequence(
    "order-flow/directional-dominance",
    "Dominance state with hysteresis",
    "asymmetry readings in [-1, 1]",
    [
      spec(
        "on",
        "θ_on",
        "Entry threshold",
        0,
        1,
        0.05,
        0.6,
        "none",
        "Magnitude needed to enter a dominance state",
        "Fewer, stronger episodes",
      ),
      spec(
        "off",
        "θ_off",
        "Exit threshold",
        0,
        1,
        0.05,
        0.3,
        "none",
        "Magnitude below which the state ends",
        "Episodes end sooner",
      ),
    ],
    (input, p) => {
      if (p.off > p.on)
        return {
          value: null,
          vars: { reason: "exit threshold must not exceed entry threshold" },
        };
      let state = 0;
      const series = input.map((x) => {
        if (x > p.on) state = 1;
        else if (x < -p.on) state = -1;
        else if (state !== 0 && state * x < p.off) state = 0;
        return state;
      });
      return {
        value: series.length ? state : null,
        vars: { last: input[input.length - 1] ?? null },
        series,
      };
    },
    [0.2, 0.7, 0.45, 0.25, -0.8],
    { on: 0.6, off: 0.3 },
    -1,
  ),
  sequence(
    "order-flow/flow-persistence",
    "Share of consecutive intervals with the same net side",
    "volume delta per completed interval",
    [],
    (input) => {
      const x = signs(input).filter((s) => s !== 0);
      if (x.length < 2)
        return { value: null, vars: { reason: "need two non-zero intervals" } };
      let same = 0,
        runs = 1;
      for (let i = 1; i < x.length; i++)
        if (x[i] === x[i - 1]) same++;
        else runs++;
      return {
        value: same / (x.length - 1),
        vars: {
          same,
          pairs: x.length - 1,
          runs,
          "mean run length": x.length / runs,
        },
      };
    },
    [10, 5, 3, -4, -2, 7],
    {},
    0.6,
  ),
  sequence(
    "order-flow/signed-flow-autocorrelation",
    "Lag-k correlation of signed flow",
    "signed flow by trade",
    [
      spec(
        "k",
        "k",
        "Lag",
        1,
        100,
        1,
        1,
        "trades",
        "Distance between the paired trades",
        "Looks further back",
      ),
      halfLife,
    ],
    (input, p) => ({
      value: lagCorrelation(input, p.k, p.h),
      vars: {
        pairs: Math.max(0, input.length - p.k),
        "original draft recursion":
          input.length > p.k ? draftCorrelation(input, p.k, p.h) : null,
      },
    }),
    [1, -1, 1, -1, 1, -1],
    { k: 1, h: 4 },
    -1,
  ),
  sequence(
    "order-flow/flow-reversal",
    "Sign change of smoothed flow with a dead band",
    "signed flow by update",
    [
      halfLife,
      spec(
        "floor",
        "θ",
        "Dead band",
        0,
        1000000,
        0.1,
        0.5,
        "quantity",
        "Smoothed magnitude needed to take a side",
        "Ignores weak oscillation",
      ),
    ],
    (input, p) => {
      let side = 0,
        count = 0,
        event = 0;
      const series = ewmaSeries(input, p.h).map((y) => {
        event = 0;
        if (Math.abs(y) > p.floor) {
          const s = Math.sign(y);
          if (side !== 0 && s !== side) {
            event = s;
            count++;
          }
          side = s;
        }
        return event;
      });
      return {
        value: input.length ? event : null,
        vars: { "confirmed side": side, reversals: count },
        series,
      };
    },
    [4, 4, -8, -8],
    { h: 1, floor: 0.5 },
    0,
  ),
  sequence(
    "order-flow/flow-exhaustion",
    "Contraction of smoothed pressure",
    "signed flow by update",
    [halfLife],
    (input, p) => {
      const y = ewmaSeries(input, p.h);
      const steps = y.map((v, i) => exhaustion(i ? y[i - 1] : 0, v));
      const lastStep = steps[steps.length - 1];
      let peak = 0;
      // A state of exactly zero has not changed sign: the drop from the peak is 1.
      for (const v of y)
        peak = v * peak < 0 || Math.abs(v) > Math.abs(peak) ? v : peak;
      const now = y[y.length - 1] ?? 0;
      return {
        value: lastStep?.contraction ?? null,
        vars: {
          state: y.length ? now : null,
          reversal: lastStep?.reversal ?? null,
          "original draft E": lastStep?.original ?? null,
          "drop from episode peak": peak === 0 ? null : 1 - now / peak,
        },
        series: steps.map((s) => s.contraction),
      };
    },
    [-8, -8, 0],
    { h: 1 },
    0.5,
  ),
  sequence(
    "order-flow/flow-concentration",
    "Herfindahl concentration of volume over time slices",
    "volume per time slice",
    [],
    (input) => {
      const x = input.filter((v) => v >= 0);
      const total = x.reduce((a, b) => a + b, 0);
      if (!total) return { value: null, vars: { reason: "no volume" } };
      const h = x.reduce((a, b) => a + (b / total) ** 2, 0);
      return {
        value: h,
        vars: {
          total,
          slices: x.length,
          "effective number of slices": 1 / h,
          "largest share": Math.max(...x) / total,
        },
      };
    },
    [1, 1, 2, 4],
    {},
    22 / 64,
  ),
  sequence(
    "order-flow/flow-acceleration",
    "Change in net flow rate between equal intervals",
    "net flow per completed interval",
    [
      spec(
        "tau",
        "τ",
        "Interval length",
        0.001,
        86400,
        0.001,
        10,
        "seconds",
        "Duration of every interval",
        "Lower rates and lower acceleration",
      ),
    ],
    (input, p) => {
      const series = input.map((x, i) =>
        i ? (x - input[i - 1]) / (p.tau * p.tau) : null,
      );
      return {
        value: series.length > 1 ? series[series.length - 1] : null,
        vars: {
          "last rate": input.length ? input[input.length - 1] / p.tau : null,
        },
        series,
      };
    },
    [10, 30, 20],
    { tau: 10 },
    -0.1,
  ),
  flow(
    "order-flow/flow-divergence",
    "Volume imbalance minus price efficiency",
    (f) => {
      const i = imbalance(f);
      if (i === null || f.path === 0) return null;
      return i - ((f.last ?? 0) - (f.first ?? 0)) / f.path;
    },
    [null, 0, -1, 0, 0.2 - 0.5, null, null],
  ),
  sequence(
    "order-flow/order-size-distribution",
    "Share of trades in one size bin",
    "trade sizes",
    [
      spec(
        "bin",
        "k",
        "Bin",
        0,
        30,
        1,
        1,
        "index",
        "Bin k holds sizes from 2^k up to but excluding 2^(k+1)",
        "Selects larger trades",
      ),
    ],
    (input, p) => {
      const x = input.filter((v) => v >= 1);
      if (!x.length)
        return {
          value: null,
          vars: { reason: "no sizes of at least one unit" },
        };
      const counts: number[] = [];
      for (const v of x) {
        const k = Math.floor(Math.log2(v));
        counts[k] = (counts[k] ?? 0) + 1;
      }
      const series = Array.from(counts, (c) => (c ?? 0) / x.length);
      return {
        value: series[p.bin] ?? 0,
        vars: { trades: x.length, "count in bin": counts[p.bin] ?? 0 },
        series,
      };
    },
    [1, 2, 3, 5, 8, 2, 1, 40],
    { bin: 1 },
    3 / 8,
  ),
  sequence(
    "order-flow/trade-size-moments",
    "Moments of trade size",
    "trade sizes",
    [window],
    (input, p) => {
      const m = moments(positive(input).slice(-p.n));
      return {
        value: m?.mean ?? null,
        vars: {
          n: m?.n ?? 0,
          variance: m?.variance ?? null,
          skewness: m?.skewness ?? null,
          kurtosis: m?.kurtosis ?? null,
        },
      };
    },
    [2, 2, 2, 10],
    { n: 100 },
    4,
  ),
  sequence(
    "order-flow/trade-size-quantiles",
    "Nearest-rank trade-size quantile",
    "trade sizes",
    [
      window,
      spec(
        "q",
        "q",
        "Quantile level",
        0.01,
        1,
        0.01,
        0.5,
        "probability",
        "Share of trades at or below the result",
        "Moves towards the largest trade",
      ),
    ],
    (input, p) => {
      const x = positive(input).slice(-p.n);
      return {
        value: quantile(x, p.q),
        vars: {
          n: x.length,
          rank: x.length ? Math.max(1, Math.ceil(p.q * x.length - 1e-9)) : null,
        },
      };
    },
    [5, 1, 9, 3, 7],
    { n: 100, q: 0.5 },
    5,
  ),
  sequence(
    "order-flow/round-size-concentration",
    "Share of trades within tolerance of a multiple of a base size",
    "trade sizes",
    [
      spec(
        "base",
        "L",
        "Base round size",
        1,
        1000000,
        1,
        100,
        "quantity",
        "Round levels are its positive multiples",
        "Fewer sizes qualify",
      ),
      spec(
        "tol",
        "τ",
        "Relative tolerance",
        0,
        0.1,
        0.001,
        0.005,
        "ratio",
        "Allowed relative distance to the nearest multiple",
        "More sizes count as round",
      ),
    ],
    (input, p) => {
      const x = positive(input);
      if (!x.length) return { value: null, vars: { reason: "no trades" } };
      const near = x.filter((v) => {
        const level = Math.max(1, Math.round(v / p.base)) * p.base;
        return Math.abs(v - level) <= p.tol * level * (1 + 1e-12);
      });
      const volume =
        near.reduce((a, b) => a + b, 0) / x.reduce((a, b) => a + b, 0);
      return {
        value: near.length / x.length,
        vars: {
          "round trades": near.length,
          trades: x.length,
          "volume share": volume,
        },
      };
    },
    [100, 99.5, 250, 200, 37],
    { base: 100, tol: 0.005 },
    0.6,
  ),
];
