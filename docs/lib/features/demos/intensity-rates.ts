// Event-rate and point-process demonstrations (family "intensity").
import type { Demo, Output } from "../types";
import {
  LN2,
  decay,
  halfLife,
  param,
  sequence,
  stream,
  sum,
  timer,
  trade,
} from "./intensity-shared";

type Ewma = { last: number | null; start: number | null; rate: number };
const emptyEwma = (): Ewma => ({ last: null, start: null, rate: 0 });

/** Original recursion on q/dt, evaluated at its finite limit for dt = 0. */
function reciprocalGap(s: Ewma, t: number, q: number, h: number) {
  if (s.last === null)
    return {
      state: { last: t, start: t, rate: 0 },
      value: null,
      vars: { gap_s: null } as Output["vars"],
    };
  const dt = (t - s.last) / 1000;
  const x = (LN2 * dt) / h;
  const keep = Math.exp(-x);
  const add = dt > 0 ? (q * -Math.expm1(-x)) / dt : (q * LN2) / h;
  const rate = keep * s.rate + add;
  return {
    state: { last: t, start: s.start, rate },
    value: rate,
    vars: {
      gap_s: dt,
      gain: 1 - keep,
      added: add,
      warm: (t - s.start!) / 1000 >= 5 * h ? "yes" : "no",
    },
  };
}

type Count = { last: number | null; c: number };
const advance = (s: Count, t: number, h: number) =>
  s.last === null ? 0 : s.c * decay(t - s.last, h);

type Two = { last: number | null; plus: number; minus: number };
function twoSided(s: Two, t: number, side: number, h: number): Two {
  const d = s.last === null ? 0 : decay(t - s.last, h);
  return {
    last: t,
    plus: s.plus * d + (side === 1 ? 1 : 0),
    minus: s.minus * d + (side === -1 ? 1 : 0),
  };
}
const emptyTwo = (): Two => ({ last: null, plus: 0, minus: 0 });

const mu = param(
  "mu",
  "μ",
  "Baseline intensity",
  0.5,
  0.01,
  100,
  0.01,
  "events/s",
  "Rate with no excitation.",
  "Raises the floor.",
);
const alpha = param(
  "alpha",
  "α",
  "Excitation",
  0.5,
  0,
  10,
  0.01,
  "events/s",
  "Jump in intensity after one event.",
  "More self-excitation; unstable once α·h reaches ln 2.",
);

type Hawkes = { last: number | null; z: number };
const hawkesStep = (s: Hawkes, t: number, mark: number, h: number) => {
  const before = s.last === null ? 0 : s.z * decay(t - s.last, h);
  return { before, state: { last: t, z: before + mark } };
};

export const rateDemos: Demo[] = [
  stream<Ewma>({
    id: "intensity/event-arrival-rate",
    title: "EWMA of reciprocal gaps",
    params: [halfLife()],
    init: emptyEwma,
    step(s, e, p) {
      if (e.kind !== "trade")
        return {
          state: s,
          value: s.start === s.last ? null : s.rate,
          vars: {} as Output["vars"],
        };
      return reciprocalGap(s, e.t, 1, p.h);
    },
    example: {
      events: [trade(0), trade(1000), trade(2000), trade(2000)],
      params: { h: 1 },
      values: [null, 0.5, 0.75, 0.75 + LN2],
    },
  }),
  stream<Count>({
    id: "intensity/decayed-count-intensity",
    title: "Decayed event count",
    params: [halfLife()],
    init: () => ({ last: null, c: 0 }),
    step(s, e, p) {
      if (s.last === null && e.kind !== "trade")
        return { state: s, value: null, vars: {} as Output["vars"] };
      const c = advance(s, e.t, p.h) + (e.kind === "trade" ? 1 : 0);
      const value = (c * LN2) / p.h;
      return { state: { last: e.t, c }, value, vars: { count: c } };
    },
    example: {
      events: [trade(0), trade(1000), trade(2000), timer(3000)],
      params: { h: 1 },
      values: [LN2, 1.5 * LN2, 1.75 * LN2, 0.875 * LN2],
    },
  }),
  stream<{ start: number | null; times: number[] }>({
    id: "intensity/windowed-arrival-rate",
    title: "Trailing-window count",
    params: [
      param(
        "tau",
        "τ",
        "Window",
        2,
        0.1,
        600,
        0.1,
        "s",
        "Length of the trailing window.",
        "Less noise, more lag.",
      ),
    ],
    init: () => ({ start: null, times: [] }),
    step(s, e, p) {
      const start = s.start ?? e.t;
      const floor = e.t - p.tau * 1000;
      const times = s.times.filter((t) => t > floor);
      if (e.kind === "trade") times.push(e.t);
      const full = e.t - start >= p.tau * 1000;
      return {
        state: { start, times },
        value: full ? times.length / p.tau : null,
        vars: { count: times.length },
      };
    },
    example: {
      events: [trade(0), trade(500), trade(1500), trade(2000), timer(2500)],
      params: { tau: 2 },
      values: [null, null, null, 1.5, 1],
    },
  }),
  sequence({
    id: "intensity/inter-arrival-time",
    title: "Gaps between timestamps",
    inputLabel: "Timestamps in seconds, non-decreasing",
    params: [],
    compute(input) {
      const gaps = input.map((t, i) => (i === 0 ? null : t - input[i - 1]));
      const valid = gaps.every((g) => g === null || g >= 0);
      const last = valid && input.length > 1 ? gaps[gaps.length - 1] : null;
      return {
        value: last,
        series: gaps,
        vars: {
          mean:
            valid && input.length > 1
              ? (input[input.length - 1] - input[0]) / (input.length - 1)
              : null,
        },
      };
    },
    example: { input: [0, 0.5, 0.5, 2], params: {}, value: 1.5 },
  }),
  stream<Ewma>({
    id: "intensity/event-volume-intensity",
    title: "EWMA of quantity over gap",
    params: [halfLife()],
    init: emptyEwma,
    step(s, e, p) {
      if (e.kind !== "trade")
        return {
          state: s,
          value: s.start === s.last ? null : s.rate,
          vars: {} as Output["vars"],
        };
      return reciprocalGap(s, e.t, e.qty, p.h);
    },
    example: {
      events: [trade(0, 2), trade(1000, 4), trade(2000, 2), trade(2000, 1)],
      params: { h: 1 },
      values: [null, 2, 2, 2 + LN2],
    },
  }),
  stream<Two>({
    id: "intensity/signed-event-intensity",
    title: "Decayed signed count",
    params: [halfLife()],
    init: emptyTwo,
    step(s, e, p) {
      if (s.last === null && e.kind !== "trade")
        return { state: s, value: null, vars: {} as Output["vars"] };
      const n = twoSided(s, e.t, e.kind === "trade" ? e.side : 0, p.h);
      return {
        state: n,
        value: ((n.plus - n.minus) * LN2) / p.h,
        vars: { plus: n.plus, minus: n.minus },
      };
    },
    example: {
      events: [trade(0, 1, 1), trade(1000, 1, 1), trade(2000, 1, -1)],
      params: { h: 1 },
      values: [LN2, 1.5 * LN2, -0.25 * LN2],
    },
  }),
  sequence({
    id: "intensity/directional-intensity-imbalance",
    title: "Signed indicator EWMA imbalance",
    inputLabel: "Per update: 1 positive, -1 negative, 0 none",
    params: [halfLife("updates")],
    compute(input, p) {
      const a = 1 - Math.pow(2, -1 / p.h);
      let plus = 0;
      let minus = 0;
      const series = input.map((x) => {
        plus = (1 - a) * plus + (x === 1 ? a : 0);
        minus = (1 - a) * minus + (x === -1 ? a : 0);
        return plus + minus > 0 ? (plus - minus) / (plus + minus) : null;
      });
      return {
        value: series.length ? series[series.length - 1] : null,
        series,
        vars: { plus, minus },
      };
    },
    example: { input: [1, 1, -1, 0], params: { h: 1 }, value: -1 / 7 },
  }),
  stream<Two>({
    id: "intensity/relative-intensity-ratio",
    title: "Buy rate over sell rate",
    params: [halfLife()],
    init: emptyTwo,
    step(s, e, p) {
      if (s.last === null && e.kind !== "trade")
        return { state: s, value: null, vars: {} as Output["vars"] };
      const n = twoSided(s, e.t, e.kind === "trade" ? e.side : 0, p.h);
      const value = n.minus > 0 ? n.plus / n.minus : null;
      return {
        state: n,
        value,
        vars: {
          buy_rate: (n.plus * LN2) / p.h,
          sell_rate: (n.minus * LN2) / p.h,
          log_ratio: value !== null && value > 0 ? Math.log(value) : null,
        },
      };
    },
    example: {
      events: [trade(0, 1, 1), trade(1000, 1, -1), trade(2000, 1, 1)],
      params: { h: 1 },
      values: [null, 0.5, 2.5],
    },
  }),
  sequence({
    id: "intensity/burstiness",
    title: "Coefficient of variation of gaps",
    inputLabel: "Inter-arrival gaps",
    params: [halfLife("events")],
    compute(input, p) {
      const a = 1 - Math.pow(2, -1 / p.h);
      let w = 0;
      let m = 0;
      let q = 0;
      let original: number | null = null;
      const series = input.map((x) => {
        w = (1 - a) * w + a;
        m = (1 - a) * m + a * x;
        q = (1 - a) * q + a * x * x;
        original = m > 0 ? Math.sqrt(Math.max(q - m * m, 0)) / m : null;
        const mean = m / w;
        return mean > 0
          ? Math.sqrt(Math.max(q / w - mean * mean, 0)) / mean
          : null;
      });
      return {
        value: series.length ? series[series.length - 1] : null,
        series,
        vars: { weight: w, mean: w ? m / w : null, zero_seeded: original },
      };
    },
    example: {
      input: [1, 3],
      params: { h: 1 },
      value: Math.sqrt(8 / 9) / (7 / 3),
    },
  }),
  sequence({
    id: "intensity/goh-barabasi-burstiness",
    title: "Goh–Barabási burstiness",
    inputLabel: "Inter-arrival gaps",
    params: [],
    compute(input) {
      const n = input.length;
      const mean = n ? sum(input) / n : 0;
      if (n < 2 || !(mean > 0))
        return { value: null, vars: { n } as Output["vars"] };
      const sd = Math.sqrt(sum(input.map((x) => (x - mean) ** 2)) / n);
      const r = sd / mean;
      const hi = Math.sqrt(n + 1);
      const lo = Math.sqrt(n - 1);
      return {
        value: (r - 1) / (r + 1),
        vars: { cv: r, finite_size: (hi * r - lo) / ((hi - 2) * r + lo) },
      };
    },
    example: {
      input: [1, 1, 1, 5],
      params: {},
      value: (Math.sqrt(3) / 2 - 1) / (Math.sqrt(3) / 2 + 1),
    },
  }),
  sequence({
    id: "intensity/local-variation",
    title: "Local variation of gaps",
    inputLabel: "Inter-arrival gaps",
    params: [],
    compute(input) {
      const terms = input
        .slice(1)
        .map((x, i) =>
          x + input[i] > 0 ? ((input[i] - x) / (input[i] + x)) ** 2 : null,
        );
      const ok = terms.filter((x): x is number => x !== null);
      return {
        value: ok.length ? (3 * sum(ok)) / ok.length : null,
        series: [null, ...terms],
        vars: { pairs: ok.length },
      };
    },
    example: { input: [1, 3, 1], params: {}, value: 0.75 },
  }),
  stream<Hawkes>({
    id: "intensity/exponential-hawkes",
    title: "Exponential Hawkes intensity",
    params: [mu, alpha, halfLife()],
    init: () => ({ last: null, z: 0 }),
    step(s, e, p) {
      const x = hawkesStep(s, e.t, e.kind === "trade" ? 1 : 0, p.h);
      return {
        state: s.last === null && e.kind !== "trade" ? s : x.state,
        value: p.mu + p.alpha * x.state.z,
        vars: {
          before_event: p.mu + p.alpha * x.before,
          z: x.state.z,
          branching_ratio: (p.alpha * p.h) / LN2,
        },
      };
    },
    example: {
      events: [trade(0), trade(1000), trade(1000), timer(2000)],
      params: { mu: 0.5, alpha: 0.5, h: 1 },
      values: [1, 1.25, 1.75, 1.125],
    },
  }),
  stream<Two>({
    id: "intensity/multivariate-hawkes",
    title: "Buy and sell Hawkes intensities",
    params: [
      mu,
      {
        ...alpha,
        key: "self",
        symbol: "α_s",
        label: "Same side",
        default: 0.4,
      },
      {
        ...alpha,
        key: "cross",
        symbol: "α_c",
        label: "Opposite side",
        default: 0.2,
      },
      halfLife(),
    ],
    init: emptyTwo,
    step(s, e, p) {
      const n = twoSided(s, e.t, e.kind === "trade" ? e.side : 0, p.h);
      const buy = p.mu + p.self * n.plus + p.cross * n.minus;
      return {
        state: s.last === null && e.kind !== "trade" ? s : n,
        value: buy,
        vars: {
          buy,
          sell: p.mu + p.cross * n.plus + p.self * n.minus,
          spectral_radius: ((p.self + p.cross) * p.h) / LN2,
        },
      };
    },
    example: {
      events: [trade(0, 1, 1), trade(1000, 1, -1)],
      params: { mu: 0.5, self: 0.4, cross: 0.2, h: 1 },
      values: [0.9, 0.9],
    },
  }),
  stream<Hawkes>({
    id: "intensity/marked-hawkes",
    title: "Size-marked Hawkes intensity",
    params: [
      mu,
      { ...alpha, default: 0.25 },
      halfLife(),
      param(
        "q0",
        "q_0",
        "Reference size",
        2,
        0.001,
        1000000,
        0.001,
        "quantity",
        "Size whose mark is 1.",
        "Smaller marks.",
      ),
      param(
        "gamma",
        "γ",
        "Mark exponent",
        1,
        0,
        2,
        0.05,
        "",
        "Sensitivity of excitation to size.",
        "Large events excite more.",
      ),
    ],
    init: () => ({ last: null, z: 0 }),
    step(s, e, p) {
      const mark = e.kind === "trade" ? (e.qty / p.q0) ** p.gamma : 0;
      const x = hawkesStep(s, e.t, mark, p.h);
      return {
        state: s.last === null && e.kind !== "trade" ? s : x.state,
        value: p.mu + p.alpha * x.state.z,
        vars: { mark, z: x.state.z },
      };
    },
    example: {
      events: [trade(0, 4), trade(1000, 2)],
      params: { mu: 0.5, alpha: 0.25, h: 1, q0: 2, gamma: 1 },
      values: [1, 1],
    },
  }),
  stream<Hawkes>({
    id: "intensity/intensity-residuals",
    title: "Compensator increments",
    params: [mu, alpha, halfLife()],
    init: () => ({ last: null, z: 0 }),
    step(s, e, p) {
      if (e.kind !== "trade")
        return { state: s, value: null, vars: {} as Output["vars"] };
      if (s.last === null)
        return {
          state: { last: e.t, z: 1 },
          value: null,
          vars: {} as Output["vars"],
        };
      const dt = (e.t - s.last) / 1000;
      const beta = LN2 / p.h;
      const value =
        p.mu * dt + (p.alpha / beta) * s.z * -Math.expm1(-beta * dt);
      return {
        state: hawkesStep(s, e.t, 1, p.h).state,
        value,
        vars: { gap_s: dt, z_previous: s.z },
      };
    },
    example: {
      events: [trade(0), trade(1000), trade(2000)],
      params: { mu: 0.5, alpha: 0.5, h: 1 },
      values: [null, 0.5 + 0.25 / LN2, 0.5 + 0.375 / LN2],
    },
  }),
  sequence({
    id: "intensity/count-dispersion",
    title: "Index of dispersion of counts",
    inputLabel: "Event counts in equal time bins",
    params: [],
    compute(input) {
      const n = input.length;
      const mean = n ? sum(input) / n : 0;
      if (n < 2 || !(mean > 0))
        return { value: null, vars: { n, mean } as Output["vars"] };
      const variance = sum(input.map((x) => (x - mean) ** 2)) / (n - 1);
      return { value: variance / mean, vars: { n, mean, variance } };
    },
    example: { input: [1, 3, 0, 4], params: {}, value: 5 / 3 },
  }),
];
