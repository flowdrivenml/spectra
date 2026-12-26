// Demonstration code for the toxicity pages.
import type { MarketEvent } from "../../sampling/types";
import type { Demo, Params, SequenceDemo, StreamDemo } from "../types";
import { book, num, timer, trade } from "./impact-common";
import { markoutDemo } from "./markout";

type Buckets = { buy: number; sell: number; done: [number, number][] };
/** Split signed quantity into buckets of exactly V. */
export function fill(
  s: Buckets,
  signed: number,
  V: number,
  keep = Infinity,
): Buckets {
  let { buy, sell } = s;
  const done = [...s.done];
  let rest = Math.abs(signed);
  while (rest > 1e-12) {
    const take = Math.min(V - buy - sell, rest);
    if (signed > 0) buy += take;
    else sell += take;
    rest -= take;
    if (buy + sell >= V - 1e-9) {
      done.push([buy, sell]);
      buy = sell = 0;
    }
  }
  return { buy, sell, done: done.slice(-keep) };
}
const empty: Buckets = { buy: 0, sell: 0, done: [] };
const meanAbs = (v: number[]) =>
  v.reduce((a, x) => a + Math.abs(x), 0) / v.length;
const mean = (v: number[]) => v.reduce((a, x) => a + x, 0) / v.length;

const V = num("V", "V", "Bucket volume", "units", 1, 1e9, 10);
const n = num("n", "n", "Window", "buckets", 1, 500, 2, true);

function sequence(
  id: string,
  title: string,
  inputLabel: string,
  params: SequenceDemo["params"],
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

const equalBuckets = sequence(
  "toxicity/equal-volume-buckets",
  "Signed imbalance of each completed bucket",
  "Signed trade quantities (positive = aggressive buy)",
  [V],
  (input, p) => {
    const s = input.reduce((a, q) => fill(a, q, p.V), empty);
    const series = s.done.map(([b, a]) => (b - a) / p.V);
    return {
      value: series.length ? series[series.length - 1] : null,
      vars: {
        completed: series.length,
        "open buy": s.buy,
        "open sell": s.sell,
      },
      series,
    };
  },
  [6, -7, 2, 9],
  { V: 10 },
  0.4,
);

const vpin = sequence(
  "toxicity/vpin",
  "VPIN from signed trade quantities, full window required",
  "Signed trade quantities (positive = aggressive buy)",
  [V, n],
  (input, p) => {
    const s = input.reduce((a, q) => fill(a, q, p.V), empty);
    const im = s.done.map(([b, a]) => (b - a) / p.V);
    const series = im.map((_, i) =>
      i + 1 < p.n ? null : meanAbs(im.slice(i + 1 - p.n, i + 1)),
    );
    return {
      value: series.length ? series[series.length - 1] : null,
      vars: { completed: im.length },
      series,
    };
  },
  [6, -7, 2, 9],
  { V: 10, n: 2 },
  0.3,
);

const flow: MarketEvent[] = [
  trade(0, 100, 6, 1),
  trade(1, 100, 7, -1),
  trade(2, 100, 2, 1),
  trade(3, 100, 9, 1),
];

const aggressor: StreamDemo<Buckets> = {
  id: "toxicity/aggressor-vpin",
  kind: "stream",
  title: "Aggressor-classified VPIN on a trade stream",
  params: [V, n],
  init: () => empty,
  step(s, e, p) {
    let next = s;
    if (e.kind === "gap") next = empty;
    else if (e.kind === "trade" && e.side !== 0)
      next = fill(s, e.side * e.qty, p.V, p.n);
    const full = next.done.length >= p.n;
    return {
      state: next,
      value: full ? meanAbs(next.done.map(([b, a]) => (b - a) / p.V)) : null,
      vars: {
        "buckets in window": next.done.length,
        "open buy": next.buy,
        "open sell": next.sell,
      },
    };
  },
  example: {
    events: flow,
    params: { V: 10, n: 2 },
    values: [null, null, null, 0.3],
  },
};

/** Standard normal CDF (Abramowitz and Stegun 7.1.26, error below 1e-7). */
export function normalCdf(z: number) {
  const x = Math.abs(z) / Math.SQRT2;
  const t = 1 / (1 + 0.3275911 * x);
  const erf =
    1 -
    t *
      (0.254829592 +
        t *
          (-0.284496736 +
            t * (1.421413741 + t * (-1.453152027 + t * 1.061405429)))) *
      Math.exp(-x * x);
  return z === 0 ? 0.5 : 0.5 + (Math.sign(z) * erf) / 2;
}

const bulk = sequence(
  "toxicity/bulk-volume-vpin",
  "Bulk volume classification of one bucket",
  "Pairs: bar price change, bar volume",
  [num("sigma", "σ", "Price-change scale", "price", 0.001, 1e6, 1)],
  (input, p) => {
    let buy = 0,
      total = 0;
    for (let i = 0; i + 1 < input.length; i += 2) {
      buy += input[i + 1] * normalCdf(input[i] / p.sigma);
      total += input[i + 1];
    }
    return {
      value: total > 0 ? Math.abs(2 * buy - total) / total : null,
      vars: { "estimated buy": buy, "estimated sell": total - buy },
    };
  },
  [1, 30, -1, 10],
  { sigma: 1 },
  // Uses the same CDF approximation, which the test checks separately.
  (20 * (2 * normalCdf(1) - 1)) / 40,
);

type Decay = { m: number; w: number };
function decayed(
  id: string,
  title: string,
  param: SequenceDemo["params"][number],
  step: (s: Decay, sign: number, qty: number, h: number) => Decay,
  example: StreamDemo["example"],
): StreamDemo<Decay> {
  return {
    id,
    title,
    kind: "stream",
    params: [param],
    example,
    init: () => ({ m: 0, w: 0 }),
    step(s, e, p) {
      let next = s;
      if (e.kind === "gap") next = { m: 0, w: 0 };
      else if (e.kind === "trade" && e.side !== 0)
        next = step(s, e.side, e.qty, p[param.key]);
      return {
        state: next,
        value: next.w > 0 ? Math.abs(next.m) / next.w : null,
        vars: { "signed state": next.m, "total state": next.w },
      };
    },
  };
}

const tradeDecayed = decayed(
  "toxicity/trade-decayed-imbalance",
  "Imbalance of volumes decayed per trade",
  num("h", "h", "Half-life", "trades", 0.25, 50000, 1),
  (s, sign, qty, h) => {
    const a = 1 - 2 ** (-1 / h);
    return { m: (1 - a) * s.m + a * sign * qty, w: (1 - a) * s.w + a * qty };
  },
  {
    events: [trade(0, 100, 10, 1), trade(1, 100, 4, -1), trade(2, 100, 2, 1)],
    params: { h: 1 },
    values: [1, 1 / 9, 5 / 13],
  },
);

const volumeDecayed = decayed(
  "toxicity/volume-decayed-imbalance",
  "Aggressor sign decayed by traded volume",
  num("tau", "τ", "Half-life", "units", 0.01, 1e9, 10),
  (s, sign, qty, tau) => {
    const k = 2 ** (-qty / tau);
    return { m: k * s.m + (1 - k) * sign, w: k * s.w + (1 - k) };
  },
  {
    events: [trade(0, 100, 10, 1), trade(1, 100, 10, -1), trade(2, 100, 20, 1)],
    params: { tau: 10 },
    values: [1, 1 / 3, 11 / 15],
  },
);

const window3 = num("n", "n", "Window", "buckets", 1, 500, 3, true);
const directional = sequence(
  "toxicity/directional-toxicity",
  "Signed mean bucket imbalance next to its magnitude",
  "Signed bucket imbalances in [-1, 1]",
  [window3],
  (input, p) => {
    const w = input.slice(-p.n);
    const ok = w.length >= p.n;
    return {
      value: ok ? mean(w) : null,
      vars: { magnitude: ok ? meanAbs(w) : null },
    };
  },
  [0.2, 0.4, -0.3],
  { n: 3 },
  0.1,
);

const persistence = sequence(
  "toxicity/toxicity-persistence",
  "How much of the bucket imbalance points the same way",
  "Signed bucket imbalances in [-1, 1]",
  [window3],
  (input, p) => {
    const w = input.slice(-p.n);
    const abs = w.reduce((a, x) => a + Math.abs(x), 0);
    let run = 0;
    for (let i = input.length - 1; i >= 0 && input[i] !== 0; i--) {
      if (Math.sign(input[i]) !== Math.sign(input[input.length - 1])) break;
      run++;
    }
    return {
      value:
        w.length >= p.n && abs > 0
          ? Math.abs(w.reduce((a, x) => a + x, 0)) / abs
          : null,
      vars: { "same-sign run": run },
    };
  },
  [0.2, 0.4, -0.3],
  { n: 3 },
  1 / 3,
);

const regime = sequence(
  "toxicity/toxicity-regime",
  "Trailing percentile with separate entry and exit levels",
  "VPIN values, one per completed bucket",
  [
    num("H", "H", "Reference history", "values", 1, 10000, 4, true),
    num("on", "θ_on", "Entry percentile", "fraction", 0, 1, 0.8),
    num("off", "θ_off", "Exit percentile", "fraction", 0, 1, 0.5),
  ],
  (input, p) => {
    let state = 0;
    let u: number | null = null;
    const series = input.map((x, i) => {
      if (i < p.H) return null;
      const past = input.slice(i - p.H, i);
      u = past.filter((v) => v <= x).length / p.H;
      if (u >= p.on) state = 1;
      else if (u < p.off) state = 0;
      return state;
    });
    return {
      value: input.length > p.H ? state : null,
      vars: { percentile: u },
      series,
    };
  },
  [0.2, 0.3, 0.25, 0.35, 0.5, 0.3, 0.28],
  { H: 4, on: 0.8, off: 0.5 },
  0,
);

const markout = markoutDemo(
  "toxicity/adverse-selection-markout",
  "Volume-weighted markout of the passive side",
  [num("tau", "τ", "Horizon", "ms", 1, 3600000, 10, true)],
  (x, mid) => x.side * (x.price - mid),
  {
    events: [
      book(0, 100),
      trade(1, 102, 5, 1),
      book(5, 102),
      trade(8, 102, 15, -1),
      book(15, 101),
      timer(30),
    ],
    params: { tau: 10 },
    values: [null, null, null, null, -1, -0.25],
  },
  true,
);

const logPoisson = (k: number, rate: number) => {
  let v = -rate + k * Math.log(rate);
  for (let i = 2; i <= k; i++) v -= Math.log(i);
  return v;
};
/** Posterior probability that a day with B buys and S sells had news. */
export function pinPosterior(B: number, S: number, p: Params) {
  const l = [
    Math.log(1 - p.alpha) + logPoisson(B, p.eb) + logPoisson(S, p.es),
    Math.log(p.alpha * p.delta) +
      logPoisson(B, p.eb) +
      logPoisson(S, p.es + p.mu),
    Math.log(p.alpha * (1 - p.delta)) +
      logPoisson(B, p.eb + p.mu) +
      logPoisson(S, p.es),
  ];
  const top = Math.max(...l);
  const w = l.map((v) => Math.exp(v - top));
  return (w[1] + w[2]) / (w[0] + w[1] + w[2]);
}
const rate = (key: string, symbol: string, label: string, def: number) =>
  num(key, symbol, label, "trades/day", 0.1, 100000, def);
const example = { alpha: 0.4, delta: 0.5, mu: 10, eb: 10, es: 10 };
const pin = sequence(
  "toxicity/pin",
  "PIN and the probability that one day carried information",
  "Buy count, sell count of one day",
  [
    num("alpha", "α", "News probability", "fraction", 0.01, 0.99, 0.4),
    num("delta", "δ", "Bad news probability", "fraction", 0.01, 0.99, 0.5),
    rate("mu", "μ", "Informed rate", 10),
    rate("eb", "ε_b", "Uninformed buy rate", 10),
    rate("es", "ε_s", "Uninformed sell rate", 10),
  ],
  (input, p) => {
    const [B, S] = input;
    const ok = Number.isInteger(B) && Number.isInteger(S) && B >= 0 && S >= 0;
    return {
      value: ok ? pinPosterior(B, S, p) : null,
      vars: { PIN: (p.alpha * p.mu) / (p.alpha * p.mu + p.eb + p.es) },
    };
  },
  [20, 10],
  example,
  pinPosterior(20, 10, example),
);

export const demos: Demo[] = [
  equalBuckets,
  vpin,
  aggressor,
  bulk,
  tradeDecayed,
  volumeDecayed,
  directional,
  persistence,
  regime,
  markout,
  pin,
];
