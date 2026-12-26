// Execution-pattern demonstrations (family "execution-patterns").
import type { MarketEvent } from "../../sampling/types";
import type { Demo, Output, SequenceDemo } from "../types";
import {
  entropy,
  halfLife,
  param,
  sequence,
  stream,
  sum,
  trade,
} from "./intensity-shared";

/** The set written in the basic round-size formulation (which ends with "…"). */
export const roundSet = [5, 10, 20, 25, 50, 100, 200, 500];

const id = (slug: string) => `execution-patterns/${slug}`;
const lot = (value: number, meaning = "Base unit of roundness.") =>
  param(
    "m",
    "m",
    "Round unit",
    value,
    1,
    10000,
    1,
    "lots",
    meaning,
    "Fewer sizes count as round.",
  );
const period = (value: number) =>
  param(
    "P",
    "P",
    "Period",
    value,
    1,
    3600,
    1,
    "s",
    "Cycle that phases are measured in.",
    "Tests a slower cycle.",
  );

const last = (series: (number | null)[]) =>
  series.length ? series[series.length - 1] : null;

function regularity(input: number[], h: number) {
  const a = 1 - Math.pow(2, -1 / h);
  let w = 0;
  let m = 0;
  let q = 0;
  let cv: number | null = null;
  const series = input.map((x, i) => {
    w = (1 - a) * w + a;
    m = (1 - a) * m + a * x;
    q = (1 - a) * q + a * x * x;
    const mean = m / w;
    cv = mean > 0 ? Math.sqrt(Math.max(q / w - mean * mean, 0)) / mean : null;
    return i > 0 && cv !== null ? 1 - Math.min(1, cv) : null;
  });
  return { series, cv: cv as number | null };
}

const signed = (demo: Omit<SequenceDemo, "kind">) => sequence(demo);

export const patternDemos: Demo[] = [
  sequence({
    id: id("round-size-share"),
    title: "Share of round sizes",
    inputLabel: "Trade sizes in lots",
    params: [],
    compute(input) {
      const hits = input.filter((v) => roundSet.includes(v));
      const volume = sum(input);
      return {
        value: input.length ? hits.length / input.length : null,
        vars: {
          volume_share: volume > 0 ? sum(hits) / volume : null,
          round_trades: hits.length,
        },
      };
    },
    example: { input: [10, 7, 20, 3], params: {}, value: 0.5 },
  }),
  signed({
    id: id("size-histogram-profile"),
    title: "Signed sizes into linear bins",
    inputLabel: "Signed sizes (negative is a sell)",
    params: [
      param(
        "w",
        "w",
        "Bin width",
        5,
        1,
        10000,
        1,
        "lots",
        "Width of each size bin.",
        "Coarser profile.",
      ),
      param(
        "K",
        "K",
        "Bins",
        4,
        1,
        64,
        1,
        "",
        "Number of bins; the last is open-ended.",
        "Finer tail.",
      ),
    ],
    compute(input, p) {
      const H = Array<number>(p.K).fill(0);
      const SH = [...H];
      const VH = [...H];
      for (const x of input) {
        const v = Math.abs(x);
        if (!(v > 0)) continue;
        const b = Math.min(p.K - 1, Math.floor(v / p.w));
        H[b] += 1;
        SH[b] += Math.sign(x);
        VH[b] += v;
      }
      return {
        value: H[0],
        series: H,
        vars: { H: H.join(" "), SH: SH.join(" "), VH: VH.join(" ") },
      };
    },
    example: { input: [3, -7, 12, -2], params: { w: 5, K: 4 }, value: 2 },
  }),
  sequence({
    id: id("roundness-distance"),
    title: "Distance to the nearest round size",
    inputLabel: "Trade sizes in lots",
    params: [lot(10)],
    compute(input, p) {
      if (!input.length) return { value: null, vars: {} as Output["vars"] };
      const series = input.map((v) => {
        const r = v % p.m;
        return Math.min(r, p.m - r) / p.m;
      });
      return {
        value: sum(series) / series.length,
        series,
        vars: {
          original_mean:
            sum(
              input.map((v) =>
                Math.min(...roundSet.map((k) => Math.abs(v - k))),
              ),
            ) / input.length,
        },
      };
    },
    example: { input: [10, 9, 25, 3], params: { m: 10 }, value: 0.225 },
  }),
  sequence({
    id: id("trade-size-clustering"),
    title: "Heaping ratio at multiples",
    inputLabel: "Trade sizes in lots",
    params: [{ ...lot(10), min: 3 }],
    compute(input, p) {
      const at = (r: number) => input.filter((v) => v % p.m === r).length;
      const exact = at(0);
      const near = (at(1) + at(p.m - 1)) / 2;
      return {
        value: near > 0 ? exact / near : null,
        vars: { on_multiples: exact, neighbour_mean: near },
      };
    },
    example: {
      input: [10, 10, 9, 11, 10, 20, 21, 7],
      params: { m: 10 },
      value: 8 / 3,
    },
  }),
  sequence({
    id: id("repeated-size-frequency"),
    title: "Exact size repeats",
    inputLabel: "Trade sizes in lots",
    params: [],
    compute(input) {
      const count = new Map<number, number>();
      for (const v of input) count.set(v, (count.get(v) ?? 0) + 1);
      const counts = [...count.values()];
      const n = input.length;
      return {
        value: n ? sum(counts.filter((c) => c > 1)) / n : null,
        vars: {
          mode_share: n ? Math.max(...counts) / n : null,
          distinct: counts.length,
        },
      };
    },
    example: { input: [5, 7, 5, 5, 9, 7], params: {}, value: 5 / 6 },
  }),
  sequence({
    id: id("size-concentration"),
    title: "Herfindahl index of trade sizes",
    inputLabel: "Trade sizes",
    params: [],
    compute(input) {
      const total = sum(input);
      if (!(total > 0)) return { value: null, vars: {} as Output["vars"] };
      const h = sum(input.map((v) => (v / total) ** 2));
      return { value: h, vars: { effective_trades: 1 / h } };
    },
    example: { input: [1, 1, 2], params: {}, value: 0.375 },
  }),
  sequence({
    id: id("large-trade-concentration"),
    title: "Volume share of the k largest trades",
    inputLabel: "Trade sizes",
    params: [
      param(
        "k",
        "k",
        "Largest trades",
        2,
        1,
        100,
        1,
        "trades",
        "How many of the largest.",
        "Share rises towards 1.",
      ),
    ],
    compute(input, p) {
      const total = sum(input);
      if (!(total > 0)) return { value: null, vars: {} as Output["vars"] };
      const top = [...input].sort((a, b) => b - a).slice(0, p.k);
      return { value: sum(top) / total, vars: { top_volume: sum(top), total } };
    },
    example: { input: [1, 10, 4, 5], params: { k: 2 }, value: 0.75 },
  }),
  sequence({
    id: id("trade-size-entropy"),
    title: "Entropy of exact trade sizes",
    inputLabel: "Trade sizes in lots",
    params: [],
    compute(input) {
      const count = new Map<number, number>();
      for (const v of input) count.set(v, (count.get(v) ?? 0) + 1);
      const h = entropy([...count.values()]);
      const bits = h === null ? null : h / Math.LN2;
      return {
        value: bits,
        vars: {
          distinct: count.size,
          normalized:
            bits !== null && count.size > 1
              ? bits / Math.log2(count.size)
              : null,
        },
      };
    },
    example: { input: [1, 1, 2, 4], params: {}, value: 1.5 },
  }),
  sequence({
    id: id("twap-regularity"),
    title: "Regularity of inter-arrival times",
    inputLabel: "Inter-arrival gaps",
    params: [halfLife("trades")],
    compute(input, p) {
      const r = regularity(input, p.h);
      return { value: last(r.series), series: r.series, vars: { cv: r.cv } };
    },
    example: {
      input: [1, 3],
      params: { h: 1 },
      value: 1 - Math.sqrt(8 / 9) / (7 / 3),
    },
  }),
  sequence({
    id: id("spacing-deviation-score"),
    title: "Deviation from expected spacing",
    inputLabel: "Inter-arrival gaps",
    params: [halfLife("trades")],
    compute(input, p) {
      const a = 1 - Math.pow(2, -1 / p.h);
      let w = 0;
      let m = 0;
      let wd = 0;
      let d = 0;
      const series = input.map((x) => {
        if (w > 0) {
          wd = (1 - a) * wd + a;
          d = (1 - a) * d + a * Math.abs(x - m / w);
        }
        w = (1 - a) * w + a;
        m = (1 - a) * m + a * x;
        return wd > 0 && m > 0 ? Math.max(0, 1 - d / wd / (m / w)) : null;
      });
      return {
        value: last(series),
        series,
        vars: { mean: w ? m / w : null, abs_deviation: wd ? d / wd : null },
      };
    },
    example: {
      input: [1, 3, 1],
      params: { h: 1 },
      value: 1 - 14 / 9 / (11 / 7),
    },
  }),
  sequence({
    id: id("periodic-phase-profile"),
    title: "Trades by clock phase",
    inputLabel: "Trade timestamps in seconds",
    params: [
      period(10),
      param(
        "K",
        "K",
        "Phase bins",
        5,
        2,
        120,
        1,
        "",
        "Bins per period.",
        "Finer phase resolution.",
      ),
    ],
    compute(input, p) {
      const N = Array<number>(p.K).fill(0);
      for (const t of input)
        N[
          Math.min(p.K - 1, Math.floor(((((t % p.P) + p.P) % p.P) * p.K) / p.P))
        ] += 1;
      return {
        value: input.length ? Math.max(...N) / input.length : null,
        series: N,
        vars: { counts: N.join(" ") },
      };
    },
    example: { input: [1, 11, 21, 5], params: { P: 10, K: 5 }, value: 0.75 },
  }),
  sequence({
    id: id("phase-entropy"),
    title: "Entropy of a phase profile",
    inputLabel: "Volume in each phase bin",
    params: [],
    compute(input) {
      const h = entropy(input);
      return {
        value:
          h === null || input.length < 2 ? null : h / Math.log(input.length),
        vars: { nats: h, bins: input.length },
      };
    },
    example: { input: [2, 2, 0, 0], params: {}, value: 0.5 },
  }),
  sequence({
    id: id("phase-peak-to-mean"),
    title: "Peak phase over average phase",
    inputLabel: "Volume in each phase bin",
    params: [],
    compute(input) {
      const total = sum(input);
      return {
        value: total > 0 ? (Math.max(...input) * input.length) / total : null,
        vars: { bins: input.length, total },
      };
    },
    example: { input: [6, 1, 1, 0], params: {}, value: 3 },
  }),
  stream<{ buy: number; sell: number }>({
    id: id("start-window-imbalance"),
    title: "Imbalance in the first seconds of each period",
    params: [
      period(60),
      param(
        "w",
        "w",
        "Start window",
        3,
        1,
        3600,
        1,
        "s",
        "Length of the opening window in each period.",
        "Includes more of the period.",
      ),
    ],
    init: () => ({ buy: 0, sell: 0 }),
    step(s, e, p) {
      const inside = e.kind === "trade" && e.t % (p.P * 1000) < p.w * 1000;
      const state =
        inside && e.kind === "trade"
          ? {
              buy: s.buy + (e.side === 1 ? e.qty : 0),
              sell: s.sell + (e.side === -1 ? e.qty : 0),
            }
          : s;
      const total = state.buy + state.sell;
      return {
        state,
        value: total > 0 ? (state.buy - state.sell) / total : null,
        vars: { ...state },
      };
    },
    example: {
      events: [
        trade(1000, 3, 1),
        trade(2000, 1, -1),
        trade(30000, 10, 1),
        trade(61000, 2, 1),
      ],
      params: { P: 60, w: 3 },
      values: [1, 0.5, 0.5, 2 / 3],
    },
  }),
  sequence({
    id: id("phase-coherence"),
    title: "Mean resultant length of phases",
    inputLabel: "Trade timestamps in seconds",
    params: [period(10)],
    compute(input, p) {
      const n = input.length;
      if (!n) return { value: null, vars: {} as Output["vars"] };
      const angle = input.map((t) => (2 * Math.PI * t) / p.P);
      const R =
        Math.hypot(sum(angle.map(Math.cos)), sum(angle.map(Math.sin))) / n;
      return { value: R, vars: { n, rayleigh_z: n * R * R } };
    },
    example: { input: [0, 10, 20, 5], params: { P: 10 }, value: 0.5 },
  }),
  sequence({
    id: id("count-autocorrelation"),
    title: "Autocorrelation of binned counts",
    inputLabel: "Trade counts in equal time bins",
    params: [
      param(
        "k",
        "k",
        "Lag",
        2,
        1,
        1000,
        1,
        "bins",
        "Distance between compared bins.",
        "Tests a longer period.",
      ),
    ],
    compute(input, p) {
      const n = input.length;
      const mean = n ? sum(input) / n : 0;
      const dev = input.map((x) => x - mean);
      const den = sum(dev.map((d) => d * d));
      if (p.k >= n || !(den > 0))
        return { value: null, vars: { n } as Output["vars"] };
      const num = sum(dev.slice(p.k).map((d, i) => d * dev[i]));
      return {
        value: num / den,
        vars: { n, numerator: num, denominator: den },
      };
    },
    example: { input: [3, 0, 3, 0], params: { k: 2 }, value: 0.5 },
  }),
  sequence({
    id: id("execution-burst-detection"),
    title: "Runs of closely spaced trades",
    inputLabel: "Trade timestamps in seconds, non-decreasing",
    params: [
      param(
        "tau",
        "τ",
        "Largest gap",
        0.5,
        0.001,
        60,
        0.001,
        "s",
        "Gap that still joins two trades.",
        "Longer, fewer bursts.",
      ),
      param(
        "n",
        "n_min",
        "Smallest burst",
        3,
        2,
        1000,
        1,
        "trades",
        "Trades required to report a burst.",
        "Fewer bursts.",
      ),
    ],
    compute(input, p) {
      let size = 0;
      let bursts = 0;
      let largest = 0;
      input.forEach((t, i) => {
        size = i > 0 && t - input[i - 1] <= p.tau ? size + 1 : 1;
        if (size === p.n) bursts += 1;
        largest = Math.max(largest, size);
      });
      return {
        value: bursts,
        vars: { largest_cluster: largest, open_cluster: size },
      };
    },
    example: {
      input: [0, 0.1, 0.3, 3, 3.1],
      params: { tau: 0.5, n: 3 },
      value: 1,
    },
  }),
  stream<{ t: number | null; side: number; prints: number; parents: number }>({
    id: id("trade-splitting-diagnostic"),
    title: "Prints per same-time same-side group",
    params: [],
    init: () => ({ t: null, side: 0, prints: 0, parents: 0 }),
    step(s, e: MarketEvent) {
      if (e.kind !== "trade" || e.side === 0)
        return {
          state: s,
          value: s.parents ? s.prints / s.parents : null,
          vars: {} as Output["vars"],
        };
      const same = e.t === s.t && e.side === s.side;
      const state = {
        t: e.t,
        side: e.side,
        prints: s.prints + 1,
        parents: s.parents + (same ? 0 : 1),
      };
      return {
        state,
        value: state.prints / state.parents,
        vars: { prints: state.prints, groups: state.parents },
      };
    },
    example: {
      events: [trade(0, 1), trade(0, 2), trade(0, 1), trade(500, 3, -1)],
      params: {},
      values: [1, 2, 3, 2],
    },
  }),
  sequence({
    id: id("repeated-execution-sequences"),
    title: "Repeated n-grams of trade tokens",
    inputLabel: "Token codes, one per trade",
    params: [
      param(
        "n",
        "n",
        "Pattern length",
        2,
        1,
        32,
        1,
        "trades",
        "Tokens per pattern.",
        "Repeats become rarer by chance.",
      ),
    ],
    compute(input, p) {
      const grams = input
        .slice(0, Math.max(0, input.length - p.n + 1))
        .map((_, i) => input.slice(i, i + p.n).join(","));
      const count = new Map<string, number>();
      for (const g of grams) count.set(g, (count.get(g) ?? 0) + 1);
      return {
        value: grams.length
          ? grams.filter((g) => count.get(g)! > 1).length / grams.length
          : null,
        vars: { windows: grams.length, distinct: count.size },
      };
    },
    example: { input: [1, 2, 1, 2, 3], params: { n: 2 }, value: 0.5 },
  }),
  stream<{ ask: [number, number] | null; taken: number; excess: number }>({
    id: id("hidden-activity"),
    title: "Executions beyond the displayed best ask",
    params: [],
    init: () => ({ ask: null, taken: 0, excess: 0 }),
    step(s, e) {
      if (e.kind === "book")
        return {
          state: { ask: e.asks[0] ?? null, taken: 0, excess: s.excess },
          value: s.excess,
          vars: { displayed: e.asks[0]?.[1] ?? null } as Output["vars"],
        };
      if (e.kind !== "trade" || e.side !== 1 || !s.ask || e.price !== s.ask[0])
        return { state: s, value: s.excess, vars: {} as Output["vars"] };
      const taken = s.taken + e.qty;
      const add =
        Math.max(0, taken - s.ask[1]) - Math.max(0, s.taken - s.ask[1]);
      return {
        state: { ask: s.ask, taken, excess: s.excess + add },
        value: s.excess + add,
        vars: { displayed: s.ask[1], taken },
      };
    },
    example: {
      events: [
        { kind: "book", t: 0, bids: [[100, 5]], asks: [[101, 5]] },
        trade(100, 4, 1, 101),
        trade(200, 4, 1, 101),
        { kind: "book", t: 300, bids: [[100, 5]], asks: [[101, 5]] },
      ],
      params: {},
      values: [0, 0, 3, 3],
    },
  }),
];
