// Information-theory demonstrations. All logarithms are base 2 (bits).
import type { MarketEvent } from "../../sampling/types";
import type { Demo, Output, StreamDemo } from "../types";
import {
  entropyBits,
  log2,
  none,
  pairs,
  param,
  sequence,
  sum,
  tally,
} from "./information-shared";

const F = "information/";

const alphabet = param(
  "alphabet",
  "K",
  "Alphabet size",
  "integer",
  2,
  64,
  1,
  2,
  "symbols",
  "Number of symbols that could occur, fixed in advance.",
  "Raises the maximum entropy log2 K.",
);

const joint = (x: number[], y: number[]) => x.map((v, i) => `${v}|${y[i]}`);
const H = (keys: (string | number)[]) => entropyBits(tally(keys).values());

/** Plug-in entropy rate of order m: H of (m+1)-blocks minus H of m-blocks,
 *  both counted over the same positions. */
export function conditionalBlockEntropy(input: number[], m: number) {
  const next: string[] = [];
  const context: string[] = [];
  for (let i = m; i < input.length; i++) {
    context.push(input.slice(i - m, i).join(","));
    next.push(input.slice(i - m, i + 1).join(","));
  }
  return { joint: H(next), context: H(context), n: next.length };
}

/** Lempel-Ziv 1976 exhaustive-history phrase count. */
export function lz76(input: number[]): string[] {
  const s = input.map((v) => `,${v}`);
  const phrases: string[] = [];
  let start = 0;
  while (start < s.length) {
    let len = 1;
    // Extend while the candidate also occurs starting before `start`.
    while (start + len <= s.length) {
      const word = s.slice(start, start + len).join("") + ",";
      const history = s.slice(0, start + len - 1).join("") + ",";
      if (!history.includes(word)) break;
      len++;
    }
    phrases.push(input.slice(start, start + len).join(" "));
    start += len;
  }
  return phrases;
}

/** Longest prefix of input[i..] that occurs contiguously inside the n symbols
 *  before i. `resolved` is the index of the symbol that proves maximality,
 *  or null when the data ends first. */
export function forwardMatch(input: number[], i: number, n: number) {
  const window = input.slice(i - n, i);
  const occurs = (length: number) => {
    for (let p = 0; p + length <= n; p++) {
      let k = 0;
      while (k < length && window[p + k] === input[i + k]) k++;
      if (k === length) return true;
    }
    return false;
  };
  let l = 0;
  while (l < n && i + l < input.length && occurs(l + 1)) l++;
  // A match of length n cannot be extended, so its last symbol resolves it.
  const resolved = l === n ? i + n - 1 : i + l < input.length ? i + l : null;
  return { L: l + 1, resolved };
}

export function lzMatchSeries(input: number[], n: number) {
  const series: (number | null)[] = input.map(() => null);
  const lengths: number[] = [];
  let latest = -1;
  for (let i = n; i < input.length; i++) {
    const m = forwardMatch(input, i, n);
    if (m.resolved === null) break;
    lengths.push(m.L);
    latest = m.resolved;
    // Emitted at the resolution index, not at the origin.
    series[m.resolved] =
      (Math.log2(n) * lengths.length) / lengths.reduce((a, b) => a + b, 0);
  }
  return { series, lengths, latest };
}

/** Ordinal pattern: the positions of a delay vector sorted by value,
 *  ties broken by time order. */
const pattern = (v: number[]) =>
  v
    .map((x, i) => [x, i])
    .sort((a, b) => a[0] - b[0] || a[1] - b[1])
    .map((p) => p[1])
    .join("");

const factorial = (m: number): number => (m <= 1 ? 1 : m * factorial(m - 1));

const templates = (x: number[], m: number, count: number) =>
  Array.from({ length: count }, (_, i) => x.slice(i, i + m));
const close = (a: number[], b: number[], r: number) =>
  a.every((v, k) => Math.abs(v - b[k]) <= r);

/** Pincus approximate entropy (natural log), self-matches included. */
export function apen(x: number[], m: number, r: number) {
  const phi = (dim: number) => {
    const t = templates(x, dim, x.length - dim + 1);
    return (
      sum(
        t.map((a) =>
          Math.log(t.filter((b) => close(a, b, r)).length / t.length),
        ),
      ) / t.length
    );
  };
  return { phiM: phi(m), phiM1: phi(m + 1) };
}

/** Richman-Moorman sample entropy counts: N-m templates, no self-matches. */
export function sampenCounts(x: number[], m: number, r: number) {
  const count = (dim: number) => {
    const t = templates(x, dim, x.length - m);
    let c = 0;
    for (let i = 0; i < t.length; i++)
      for (let j = i + 1; j < t.length; j++) if (close(t[i], t[j], r)) c++;
    return c;
  };
  return { B: count(m), A: count(m + 1) };
}

function distributions(input: number[], pseudo: number) {
  const k = Math.floor(input.length / 2);
  const a = input.slice(0, k).map((c) => c + pseudo);
  const b = input.slice(k, 2 * k).map((c) => c + pseudo);
  const A = sum(a);
  const B = sum(b);
  if (k < 2 || !(A > 0) || !(B > 0) || [...a, ...b].some((c) => c < 0))
    return null;
  return { p: a.map((c) => c / A), q: b.map((c) => c / B) };
}

export const klBits = (p: number[], q: number[]) =>
  sum(
    p.map((v, i) => (v === 0 ? 0 : q[i] === 0 ? Infinity : v * log2(v / q[i]))),
  );

export function transferCounts(x: number[], y: number[]) {
  const full: string[] = [];
  const past: string[] = [];
  const self: string[] = [];
  const selfPast: string[] = [];
  for (let i = 1; i < y.length; i++) {
    full.push(`${y[i]}|${y[i - 1]}|${x[i - 1]}`);
    past.push(`${y[i - 1]}|${x[i - 1]}`);
    self.push(`${y[i]}|${y[i - 1]}`);
    selfPast.push(`${y[i - 1]}`);
  }
  return {
    own: H(self) - H(selfPast),
    both: H(full) - H(past),
  };
}

type WordState = {
  buffer: number[];
  mass: Record<string, number>;
  updates: number;
};

const ewmaWords: StreamDemo<WordState> = {
  kind: "stream",
  id: F + "ewma-symbol-entropy",
  title: "Exponentially weighted word entropy of trade direction",
  params: [
    param(
      "halfLife",
      "h",
      "Half-life",
      "number",
      0.5,
      500,
      0.5,
      20,
      "symbol updates",
      "Updates after which an observation's weight halves.",
      "Longer memory, less noise, slower reaction.",
    ),
    param(
      "word",
      "w",
      "Word length",
      "integer",
      1,
      6,
      1,
      1,
      "symbols",
      "Length of the overlapping words that are counted.",
      "Longer patterns, sparser counts (2^w words).",
    ),
  ],
  init: () => ({ buffer: [], mass: {}, updates: 0 }),
  step(state, event, params) {
    let { buffer, mass, updates } = state;
    if (event.kind === "gap") buffer = [];
    else if (event.kind === "trade" && event.side !== 0) {
      buffer = [...buffer, event.side === 1 ? 1 : 0].slice(-params.word);
      if (buffer.length === params.word) {
        const keep = 2 ** (-1 / params.halfLife);
        const next: Record<string, number> = {};
        for (const [k, v] of Object.entries(mass)) next[k] = v * keep;
        const word = buffer.join("");
        next[word] = (next[word] ?? 0) + 1 - keep;
        mass = next;
        updates++;
      }
    }
    const values = Object.values(mass);
    const total = sum(values);
    const value = updates ? entropyBits(values) / params.word : null;
    return {
      state: { buffer, mass, updates },
      value,
      vars: {
        word: buffer.join("") || null,
        mass: total,
        updates,
        bits_per_word: value === null ? null : value * params.word,
        effective_count: updates
          ? (total * total) / sumSquares(updates, 2 ** (-1 / params.halfLife))
          : null,
      },
    };
  },
  example: {
    events: [1, 1, -1, 1].map((side, t): MarketEvent => ({
      kind: "trade",
      t,
      price: 100,
      qty: 1,
      side: side as 1 | -1,
    })),
    params: { halfLife: 1, word: 1 },
    values: [0, 0, 0.9852281360342515, 0.8366407419411673],
  },
};

/** Sum of squared EWMA weights after n updates with retention rho. */
function sumSquares(n: number, rho: number) {
  return ((1 - rho) ** 2 * (1 - rho ** (2 * n))) / (1 - rho * rho);
}

export const entropyDemos: Demo[] = [
  sequence(
    F + "shannon-entropy",
    "Entropy of a distribution",
    "Non-negative masses, one per symbol",
    [],
    (input) => {
      if (!input.length || input.some((v) => v < 0) || !(sum(input) > 0))
        return none("needs non-negative masses with a positive total");
      return {
        value: entropyBits(input),
        vars: { total: sum(input), max_bits: log2(input.length) },
        series: input.map((v) => v / sum(input)),
      };
    },
    { input: [2, 1, 1], params: {}, value: 1.5 },
  ),
  sequence(
    F + "plug-in-entropy",
    "Plug-in estimate with Miller-Madow correction",
    "Observed symbol codes",
    [
      param(
        "correct",
        "c",
        "Miller-Madow correction",
        "integer",
        0,
        1,
        1,
        0,
        "flag",
        "0: plug-in. 1: add the first-order bias term.",
        "Adds (observed symbols - 1) / (2 n ln 2) bits.",
      ),
    ],
    (input, p) => {
      if (!input.length) return none("no observations");
      const counts = tally(input);
      const plug = entropyBits(counts.values());
      const term = (counts.size - 1) / (2 * input.length * Math.LN2);
      return {
        value: plug + (p.correct ? term : 0),
        vars: {
          n: input.length,
          observed_symbols: counts.size,
          plug_in: plug,
          correction: term,
        },
      };
    },
    { input: [0, 0, 0, 1], params: { correct: 1 }, value: 0.9916150045702532 },
  ),
  ewmaWords,
  sequence(
    F + "normalized-entropy",
    "Normalized entropy of observed symbols",
    "Observed symbol codes",
    [alphabet],
    (input, p) => {
      if (!input.length) return none("no observations");
      const counts = tally(input);
      if (counts.size > p.alphabet)
        return none("more distinct symbols than the declared alphabet");
      const h = entropyBits(counts.values());
      const value = h / log2(p.alphabet);
      return { value, vars: { H: h, redundancy: 1 - value } };
    },
    { input: [0, 0, 1, 2], params: { alphabet: 4 }, value: 0.75 },
  ),
  sequence(
    F + "joint-entropy",
    "Joint entropy of two symbol sequences",
    "Interleaved pairs x1, y1, x2, y2, ...",
    [],
    (input) => {
      const [x, y] = pairs(input);
      if (!x.length) return none("no complete pair");
      return {
        value: H(joint(x, y)),
        vars: { n: x.length, H_X: H(x), H_Y: H(y) },
      };
    },
    { input: [0, 0, 0, 0, 1, 0, 1, 1], params: {}, value: 1.5 },
  ),
  sequence(
    F + "conditional-entropy",
    "Conditional entropy H(Y | X)",
    "Interleaved pairs x1, y1, x2, y2, ...",
    [],
    (input) => {
      const [x, y] = pairs(input);
      if (!x.length) return none("no complete pair");
      const hxy = H(joint(x, y));
      return { value: hxy - H(x), vars: { H_XY: hxy, H_X: H(x), H_Y: H(y) } };
    },
    { input: [0, 0, 0, 0, 1, 0, 1, 1], params: {}, value: 0.5 },
  ),
  sequence(
    F + "mutual-information",
    "Mutual information of two symbol sequences",
    "Interleaved pairs x1, y1, x2, y2, ...",
    [],
    (input) => {
      const [x, y] = pairs(input);
      if (!x.length) return none("no complete pair");
      const hxy = H(joint(x, y));
      return {
        value: Math.max(0, H(x) + H(y) - hxy),
        vars: { H_X: H(x), H_Y: H(y), H_XY: hxy },
      };
    },
    {
      input: [0, 0, 0, 0, 1, 0, 1, 1],
      params: {},
      value: 0.31127812445913283,
    },
  ),
  sequence(
    F + "entropy-rate",
    "Conditional block entropy",
    "Symbol codes in time order",
    [
      param(
        "order",
        "m",
        "Context length",
        "integer",
        0,
        6,
        1,
        1,
        "symbols",
        "Past symbols conditioned on.",
        "Captures longer dependence; counts get sparser.",
      ),
    ],
    (input, p) => {
      if (input.length <= p.order) return none("sequence shorter than m + 1");
      const r = conditionalBlockEntropy(input, p.order);
      return {
        value: r.joint - r.context,
        vars: { windows: r.n, H_joint: r.joint, H_context: r.context },
      };
    },
    { input: [0, 1, 0, 1, 0, 1, 0], params: { order: 1 }, value: 0 },
  ),
  sequence(
    F + "lempel-ziv-complexity",
    "Lempel-Ziv 1976 phrase count",
    "Symbol codes in time order",
    [alphabet],
    (input, p) => {
      if (input.length < 2) return none("needs at least two symbols");
      if (new Set(input).size > p.alphabet)
        return none("more distinct symbols than the declared alphabet");
      const phrases = lz76(input);
      const value =
        (phrases.length * (Math.log(input.length) / Math.log(p.alphabet))) /
        input.length;
      return {
        value,
        vars: { phrases: phrases.join(" . "), c: phrases.length },
      };
    },
    {
      input: [0, 0, 0, 1, 1, 0, 1, 0],
      params: { alphabet: 2 },
      value: 1.5,
    },
  ),
  sequence(
    F + "lz-match-length",
    "Delayed match-length entropy estimate",
    "Symbol codes in time order",
    [
      param(
        "history",
        "n",
        "History length",
        "integer",
        2,
        100,
        1,
        4,
        "symbols",
        "Past symbols searched for each match.",
        "Longer matches can be found; more work per origin.",
      ),
    ],
    (input, p) => {
      const r = lzMatchSeries(input, p.history);
      if (!r.lengths.length) return none("no resolved origin yet");
      return {
        value: r.series[r.latest],
        vars: {
          match_lengths: r.lengths.join(" "),
          resolved_origins: r.lengths.length,
          available_at_index: r.latest,
        },
        series: r.series,
      };
    },
    {
      input: [0, 1, 0, 1, 0, 1, 1],
      params: { history: 4 },
      value: 0.8,
    },
  ),
  sequence(
    F + "permutation-entropy",
    "Permutation entropy",
    "Real values in time order",
    [
      param(
        "m",
        "m",
        "Embedding order",
        "integer",
        2,
        7,
        1,
        3,
        "values",
        "Values per ordinal pattern.",
        "m! patterns; needs far more data.",
      ),
      param(
        "tau",
        "τ",
        "Delay",
        "integer",
        1,
        10,
        1,
        1,
        "observations",
        "Spacing of the values in a pattern.",
        "Looks at a coarser time scale.",
      ),
    ],
    (input, p) => {
      const n = input.length - (p.m - 1) * p.tau;
      if (n < 1) return none("sequence shorter than one pattern");
      const patterns = Array.from({ length: n }, (_, i) =>
        pattern(Array.from({ length: p.m }, (_, k) => input[i + k * p.tau])),
      );
      const h = entropyBits(tally(patterns).values());
      return {
        value: h / log2(factorial(p.m)),
        vars: { patterns: patterns.join(" "), H_bits: h },
      };
    },
    {
      input: [4, 7, 9, 10, 6, 11, 3],
      params: { m: 3, tau: 1 },
      value: 0.5887621559162939,
    },
  ),
  sequence(
    F + "approximate-entropy",
    "Approximate entropy (nats)",
    "Real values in time order",
    tolerance(),
    (input, p) => {
      if (input.length <= p.m + 1) return none("series too short");
      const a = apen(input, p.m, p.r);
      return {
        value: a.phiM - a.phiM1,
        vars: { phi_m: a.phiM, phi_m_plus_1: a.phiM1 },
      };
    },
    {
      input: [1, 2, 1, 2, 1, 2],
      params: { m: 1, r: 0 },
      value: -0.020135513550688863,
    },
  ),
  sequence(
    F + "sample-entropy",
    "Sample entropy (nats)",
    "Real values in time order",
    tolerance(),
    (input, p) => {
      if (input.length <= p.m + 1) return none("series too short");
      const c = sampenCounts(input, p.m, p.r);
      if (!c.A || !c.B)
        return {
          value: null,
          vars: { A: c.A, B: c.B, undefined_because: "no matches" },
        };
      return { value: Math.log(c.B / c.A), vars: { A: c.A, B: c.B } };
    },
    {
      input: [1, 2, 1, 2, 1, 1],
      params: { m: 1, r: 0 },
      value: 0.6931471805599453,
    },
  ),
  sequence(
    F + "kl-divergence",
    "KL divergence of two count vectors",
    "Counts for P, then the same number of counts for Q",
    [pseudocount()],
    (input, p) => {
      const d = distributions(input, p.pseudo);
      if (!d) return none("needs two non-empty count vectors");
      const value = klBits(d.p, d.q);
      if (value === Infinity)
        return none("Q is zero where P is positive: divergence is infinite");
      return {
        value,
        vars: { P: d.p.join(" "), Q: d.q.join(" "), reverse: klOrNull(d) },
      };
    },
    {
      input: [3, 1, 1, 1],
      params: { pseudo: 0 },
      value: 0.18872187554086717,
    },
  ),
  sequence(
    F + "js-divergence",
    "Jensen-Shannon divergence of two count vectors",
    "Counts for P, then the same number of counts for Q",
    [pseudocount()],
    (input, p) => {
      const d = distributions(input, p.pseudo);
      if (!d) return none("needs two non-empty count vectors");
      const m = d.p.map((v, i) => (v + d.q[i]) / 2);
      const value = (klBits(d.p, m) + klBits(d.q, m)) / 2;
      return {
        value,
        vars: { M: m.join(" "), distance: Math.sqrt(value) },
      };
    },
    { input: [1, 0, 0, 1], params: { pseudo: 0 }, value: 1 },
  ),
  sequence(
    F + "transfer-entropy",
    "Transfer entropy from x to y, one lag",
    "Interleaved pairs x1, y1, x2, y2, ...",
    [],
    (input) => {
      const [x, y] = pairs(input);
      if (x.length < 2) return none("needs two pairs");
      const t = transferCounts(x, y);
      return {
        value: Math.max(0, t.own - t.both),
        vars: { H_y_given_past_y: t.own, H_y_given_both: t.both },
      };
    },
    {
      // y repeats the previous x.
      input: [0, 0, 0, 0, 1, 0, 1, 1, 0, 1, 0, 0],
      params: {},
      value: 0.9509775004326937,
    },
  ),
  sequence(
    F + "symbolization",
    "Threshold symbolizer",
    "Real values",
    [
      param(
        "width",
        "d",
        "Dead band half-width",
        "number",
        0,
        100,
        0.5,
        0,
        "input units",
        "Values within the band map to the middle symbol.",
        "More observations are called neutral.",
      ),
    ],
    (input, p): Output & { series: (number | null)[] } => {
      const series = input.map((v) => (v > p.width ? 2 : v < -p.width ? 0 : 1));
      if (!input.length) return { ...none("no values"), series };
      return {
        value: entropyBits(tally(series).values()),
        vars: { symbols: series.join(" ") },
        series,
      };
    },
    { input: [-3, 0, 2, 5], params: { width: 1 }, value: 1.5 },
  ),
];

function klOrNull(d: { p: number[]; q: number[] }) {
  const v = klBits(d.q, d.p);
  return Number.isFinite(v) ? v : "infinite";
}

function pseudocount() {
  return param(
    "pseudo",
    "κ",
    "Pseudo-count",
    "number",
    0,
    10,
    0.5,
    0.5,
    "counts",
    "Added to every cell of both count vectors.",
    "Pulls both distributions toward uniform.",
  );
}

function tolerance() {
  return [
    param(
      "m",
      "m",
      "Template length",
      "integer",
      1,
      5,
      1,
      2,
      "values",
      "Length of the shorter template.",
      "Fewer matches.",
    ),
    param(
      "r",
      "r",
      "Tolerance",
      "number",
      0,
      100,
      0.1,
      0.5,
      "input units",
      "Largest coordinate difference counted as a match.",
      "More matches, less resolution.",
    ),
  ];
}
