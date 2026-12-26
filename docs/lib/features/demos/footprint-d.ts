// Local-window geometry, concentration, memory and fit demonstrations
// (original Spectra footprint draft, local-window parts E-H and J).
import type { Demo, Output, Params, Profile, SpatialDemo } from "../types";
import type { MarketEvent, ParamSpec } from "../../sampling/types";

const param = (
  key: string,
  symbol: string,
  label: string,
  type: "integer" | "number",
  min: number,
  max: number,
  step: number,
  def: number,
  unit: string,
  meaning: string,
  raising: string,
): ParamSpec => ({
  key,
  symbol,
  label,
  type,
  min,
  max,
  step,
  default: def,
  unit,
  meaning,
  raising,
});

const K = param(
  "k",
  "k",
  "Window half-width",
  "integer",
  1,
  20,
  1,
  2,
  "price levels",
  "Levels read on each side of the close.",
  "Reads a wider neighbourhood of the close.",
);
const THETA = param(
  "theta",
  "θ",
  "Empty threshold",
  "number",
  0,
  1,
  0.05,
  0.1,
  "fraction of window mean",
  "A level is non-trivial when its volume exceeds θ times the window mean.",
  "Counts more levels as near-empty.",
);
const EPS = param(
  "eps",
  "ε",
  "Denominator guard",
  "number",
  0.001,
  100,
  0.001,
  1,
  "volume units",
  "Added to a volume denominator.",
  "Damps the ratio in quiet windows.",
);
const HALF = param(
  "h",
  "h",
  "Memory half-life",
  "number",
  0.25,
  100,
  0.25,
  1,
  "bars",
  "Half-life of the per-price EWMA.",
  "Remembers older bars for longer.",
);
const W = param(
  "w",
  "W",
  "Threshold history",
  "integer",
  1,
  200,
  1,
  2,
  "bars",
  "Past bars used for the strength quantile.",
  "Compares with a longer history.",
);
const Q = param(
  "q",
  "q",
  "Strength quantile",
  "number",
  0.5,
  0.99,
  0.01,
  0.8,
  "probability",
  "Quantile of past masses that a mass must exceed.",
  "Flags fewer bars.",
);

type Window = {
  x: number[];
  B: number[];
  S: number[];
  V: number[];
  D: number[];
  A: number[];
};
const windowOf = (
  at: (price: number) => [number, number],
  close: number,
  k: number,
): Window => {
  const x = Array.from({ length: 2 * k + 1 }, (_, i) => i - k);
  const pairs = x.map((o) => at(close + o));
  const B = pairs.map((p) => p[0]);
  const S = pairs.map((p) => p[1]);
  const D = B.map((b, i) => b - S[i]);
  return { x, B, S, V: B.map((b, i) => b + S[i]), D, A: D.map(Math.abs) };
};
const sum = (a: number[]) => a.reduce((s, v) => s + v, 0);
const dot = (a: number[], b: number[]) => sum(a.map((v, i) => v * b[i]));
const com = (x: number[], w: number[]) =>
  sum(w) === 0 ? null : dot(x, w) / sum(w);
const slope = (x: number[], y: number[]) => dot(x, y) / dot(x, x);
const quadratic = (x: number[], y: number[]) => {
  const k = (x.length - 1) / 2;
  const m2 = (k * (k + 1)) / 3;
  const p2 = x.map((v) => v * v - m2);
  const c = dot(p2, y) / dot(p2, p2);
  return { a: sum(y) / y.length - c * m2, b: slope(x, y), c };
};
const variance = (y: number[]) => {
  const mean = sum(y) / y.length;
  return sum(y.map((v) => (v - mean) ** 2)) / y.length;
};
const share = (y: number[]) => (sum(y) === 0 ? null : Math.max(...y) / sum(y));
const dct = (y: number[], order: number) =>
  sum(y.map((v, i) => v * Math.cos((Math.PI * order * (i + 0.5)) / y.length)));
/** Offsets of the levels strictly above (dir = 1) or below (dir = -1) the close. */
const side = (w: Window, dir: 1 | -1) =>
  w.x
    .map((o, i) => ({ d: o * dir, i }))
    .filter((e) => e.d > 0)
    .sort((a, b) => a.d - b.d);
/** Largest-volume level; ties go to the smallest distance, then the lower price. */
const wallOffset = (w: Window) => {
  const top = Math.max(...w.V);
  if (top <= 0) return null;
  return w.x
    .filter((_, i) => w.V[i] === top)
    .sort((a, b) => Math.abs(a) - Math.abs(b) || a - b)[0];
};

const exampleProfile: Profile = {
  close: 100,
  levels: [
    { price: 98, buy: 2, sell: 6 },
    { price: 99, buy: 3, sell: 1 },
    { price: 100, buy: 5, sell: 5 },
    { price: 101, buy: 0, sell: 0 },
    { price: 102, buy: 12, sell: 4 },
  ],
};

function spatial(
  slug: string,
  title: string,
  extra: ParamSpec[],
  value: number | null,
  f: (w: Window, p: Params) => Output,
): SpatialDemo {
  const params = [K, ...extra];
  return {
    kind: "spatial",
    id: `footprint/${slug}`,
    title,
    params,
    compute(profile, p) {
      const map = new Map<number, [number, number]>();
      for (const l of profile.levels) {
        const old = map.get(l.price) ?? [0, 0];
        map.set(l.price, [old[0] + l.buy, old[1] + l.sell]);
      }
      const w = windowOf(
        (price) => map.get(price) ?? [0, 0],
        profile.close,
        p.k,
      );
      return {
        ...f(w, p),
        perLevel: profile.levels.map((l) =>
          Math.abs(l.price - profile.close) <= p.k ? l.buy + l.sell : null,
        ),
      };
    },
    example: {
      profile: exampleProfile,
      params: Object.fromEntries(params.map((s) => [s.key, s.default])),
      value,
    },
  };
}

const out = (value: number | null, vars: Output["vars"] = {}): Output => ({
  value,
  vars,
});

const gapStats = (w: Window, theta: number) => {
  const eps = (theta * sum(w.V)) / w.V.length;
  const empty = w.V.map((v) => !(v > eps));
  let run = 0;
  let longest = 0;
  for (const e of empty) {
    run = e ? run + 1 : 0;
    longest = Math.max(longest, run);
  }
  return { eps, count: empty.filter(Boolean).length, longest };
};
const first = (w: Window, theta: number, dir: 1 | -1) => {
  const { eps } = gapStats(w, theta);
  const hit = side(w, dir).find((e) => w.V[e.i] > eps);
  return out(hit ? hit.d : null, { eps, censored: hit ? "no" : "yes" });
};
const clearance = (w: Window, eps: number, dir: 1 | -1) => {
  const mass = sum(side(w, dir).map((e) => w.V[e.i]));
  return out(1 / (mass + eps), { mass });
};
const fit = (y: number[], x: number[], which: number) => {
  const c = quadratic(x, y);
  return out([c.a, c.b, c.c][which], c);
};
const WHICH = param(
  "coef",
  "j",
  "Coefficient shown (0 a, 1 b, 2 c)",
  "integer",
  0,
  2,
  1,
  1,
  "index",
  "Selects the reported coefficient.",
  "Moves from level to tilt to curvature.",
);
const ORDER = param(
  "order",
  "m",
  "DCT order",
  "integer",
  1,
  2,
  1,
  1,
  "index",
  "Which low-frequency coefficient is reported.",
  "Measures a finer shape.",
);
const piecewise = (w: Window) => {
  const fitSide = (keep: (o: number) => boolean) => {
    const idx = w.x.map((_, i) => i).filter((i) => keep(w.x[i]));
    if (idx.length < 2) return null;
    const xs = idx.map((i) => w.x[i]);
    const mean = sum(xs) / xs.length;
    return slope(
      xs.map((v) => v - mean),
      idx.map((i) => w.V[i]),
    );
  };
  return { below: fitSide((o) => o < 0), above: fitSide((o) => o > 0) };
};

const spatialDemos: SpatialDemo[] = [
  spatial("local-volume-com", "Local volume centre of mass", [], 12 / 38, (w) =>
    out(com(w.x, w.V), { mass: sum(w.V), moment: dot(w.x, w.V) }),
  ),
  spatial("local-delta-com", "Local delta centre of mass", [], 22 / 6, (w) =>
    out(com(w.x, w.D), {
      netDelta: sum(w.D),
      moment: dot(w.x, w.D),
      absWeightedCom: com(w.x, w.A),
    }),
  ),
  spatial(
    "local-com-distance",
    "Volume and delta COM distance",
    [],
    22 / 6 - 12 / 38,
    (w) => {
      const v = com(w.x, w.V);
      const d = com(w.x, w.D);
      return out(v === null || d === null ? null : Math.abs(v - d), {
        volumeCom: v,
        deltaCom: d,
      });
    },
  ),
  spatial("local-volume-slope", "Local volume slope", [], 1.2, (w) =>
    out(slope(w.x, w.V), { moment: dot(w.x, w.V), sxx: dot(w.x, w.x) }),
  ),
  spatial("local-delta-slope", "Local delta slope", [], 2.2, (w) =>
    out(slope(w.x, w.D), { moment: dot(w.x, w.D), sxx: dot(w.x, w.x) }),
  ),
  spatial(
    "local-volume-curvature",
    "Local volume curvature",
    [],
    24 / 14,
    (w) => out(quadratic(w.x, w.V).c, quadratic(w.x, w.V)),
  ),
  spatial("local-delta-curvature", "Local delta curvature", [], 6 / 14, (w) =>
    out(quadratic(w.x, w.D).c, quadratic(w.x, w.D)),
  ),
  spatial(
    "local-volume-dispersion",
    "Local volume variance",
    [],
    29.44,
    (w) => {
      const mean = sum(w.V) / w.V.length;
      return out(variance(w.V), {
        mean,
        cv: mean === 0 ? null : Math.sqrt(variance(w.V)) / mean,
      });
    },
  ),
  spatial(
    "local-abs-delta-dispersion",
    "Local absolute-delta variance",
    [],
    8.96,
    (w) => out(variance(w.A), { mean: sum(w.A) / w.A.length }),
  ),
  spatial(
    "local-volume-concentration",
    "Local volume concentration",
    [],
    16 / 38,
    (w) =>
      out(share(w.V), {
        max: Math.max(...w.V),
        mass: sum(w.V),
        levels: w.V.length,
      }),
  ),
  spatial(
    "local-abs-delta-concentration",
    "Local absolute-delta concentration",
    [],
    8 / 14,
    (w) => out(share(w.A), { max: Math.max(...w.A), total: sum(w.A) }),
  ),
  spatial(
    "local-empty-level-count",
    "Near-empty level count",
    [THETA],
    1,
    (w, p) => {
      const g = gapStats(w, p.theta);
      return out(g.count, { eps: g.eps });
    },
  ),
  spatial("local-largest-gap", "Largest low-volume gap", [THETA], 1, (w, p) => {
    const g = gapStats(w, p.theta);
    return out(g.longest, { eps: g.eps });
  }),
  spatial(
    "local-first-liquidity-above",
    "First non-trivial volume above",
    [THETA],
    2,
    (w, p) => first(w, p.theta, 1),
  ),
  spatial(
    "local-first-liquidity-below",
    "First non-trivial volume below",
    [THETA],
    1,
    (w, p) => first(w, p.theta, -1),
  ),
  spatial(
    "local-clearance-above",
    "Clearance index above",
    [EPS],
    1 / 17,
    (w, p) => clearance(w, p.eps, 1),
  ),
  spatial(
    "local-clearance-below",
    "Clearance index below",
    [EPS],
    1 / 13,
    (w, p) => clearance(w, p.eps, -1),
  ),
  spatial(
    "local-close-vs-volume-com",
    "Close minus local volume COM",
    [],
    -12 / 38,
    (w) => {
      const c = com(w.x, w.V);
      return out(c === null ? null : -c, { volumeCom: c });
    },
  ),
  spatial(
    "local-close-vs-wall",
    "Close minus dominant wall price",
    [],
    -2,
    (w) => {
      const o = wallOffset(w);
      return out(o === null ? null : -o || 0, { wallOffset: o });
    },
  ),
  spatial(
    "local-volume-polyfit",
    "Quadratic fit of the volume profile",
    [WHICH],
    1.2,
    (w, p) => fit(w.V, w.x, p.coef),
  ),
  spatial(
    "local-abs-delta-polyfit",
    "Quadratic fit of the absolute-delta profile",
    [WHICH],
    0.6,
    (w, p) => fit(w.A, w.x, p.coef),
  ),
  spatial(
    "local-delta-polyfit",
    "Quadratic fit of the signed-delta profile",
    [WHICH],
    2.2,
    (w, p) => fit(w.D, w.x, p.coef),
  ),
  spatial(
    "local-volume-dct",
    "DCT of the volume profile",
    [ORDER],
    (8 - 16) * Math.cos(Math.PI / 10) + 4 * Math.cos((3 * Math.PI) / 10),
    (w, p) =>
      out(dct(w.V, p.order), {
        mass: sum(w.V),
        normalised: sum(w.V) === 0 ? null : dct(w.V, p.order) / sum(w.V),
      }),
  ),
  spatial(
    "local-abs-delta-dct",
    "DCT of the absolute-delta profile",
    [ORDER],
    (4 - 8) * Math.cos(Math.PI / 10) + 2 * Math.cos((3 * Math.PI) / 10),
    (w, p) =>
      out(dct(w.A, p.order), {
        total: sum(w.A),
        normalised: sum(w.A) === 0 ? null : dct(w.A, p.order) / sum(w.A),
      }),
  ),
  spatial(
    "local-piecewise-slopes",
    "Slopes below and above the close",
    [],
    16,
    (w) => {
      const s = piecewise(w);
      return out(s.above, { below: s.below, above: s.above });
    },
  ),
  spatial(
    "local-slope-asymmetry",
    "Left and right slope asymmetry",
    [],
    20,
    (w) => {
      const s = piecewise(w);
      const ok = s.above !== null && s.below !== null;
      return out(ok ? s.above! - s.below! : null, {
        below: s.below,
        above: s.above,
        outwardDifference: ok ? s.above! + s.below! : null,
      });
    },
  ),
];

// Bar-clock memory: trades fill the current bar, a timer closes it.
type Levels = Record<number, [number, number]>;
type Bar = { levels: Levels; open: number | null; close: number | null };
type Memory = {
  bar: Bar;
  map: Levels | null;
  close: number | null;
  wall: number | null;
  dominant: number | null;
  signEwma: number | null;
  imbalanceEwma: number | null;
  resist: number[];
  support: number[];
};
const emptyBar = (): Bar => ({ levels: {}, open: null, close: null });
const emptyMemory = (): Memory => ({
  bar: emptyBar(),
  map: null,
  close: null,
  wall: null,
  dominant: null,
  signEwma: null,
  imbalanceEwma: null,
  resist: [],
  support: [],
});

/** Linear-interpolation (type 7) quantile. */
export const quantile = (values: number[], q: number) => {
  const s = [...values].sort((a, b) => a - b);
  const h = (s.length - 1) * q;
  const lo = Math.floor(h);
  return s[lo] + (h - lo) * ((s[Math.ceil(h)] ?? s[lo]) - s[lo]);
};

type Closed = {
  state: Memory;
  w: Window;
  prev: Window | null;
  open: number;
  close: number;
  lambda: number;
  resist: number;
  support: number;
};

function closeBar(state: Memory, p: Params): Closed | null {
  const close = state.bar.close ?? state.close;
  if (close === null) return null;
  const open = state.bar.open ?? close;
  const lambda = 1 - 2 ** (-1 / p.h);
  // Zero initialization: before the first closed bar every price holds 0.
  const before = state.map ?? {};
  const map: Levels = {};
  for (const key of new Set([
    ...Object.keys(before),
    ...Object.keys(state.bar.levels),
  ])) {
    const price = Number(key);
    const m = before[price] ?? [0, 0];
    const x = state.bar.levels[price] ?? [0, 0];
    map[price] = [m[0] + lambda * (x[0] - m[0]), m[1] + lambda * (x[1] - m[1])];
  }
  const at = (levels: Levels) => (price: number) =>
    levels[price] ?? ([0, 0] as [number, number]);
  const w = windowOf(at(map), close, p.k);
  const prev = state.map === null ? null : windowOf(at(state.map), close, p.k);
  return {
    state: { ...state, bar: emptyBar(), map, close },
    w,
    prev,
    open,
    close,
    lambda,
    resist: sum(side(w, 1).map((e) => w.B[e.i])),
    support: sum(side(w, -1).map((e) => w.S[e.i])),
  };
}

const trade = (
  t: number,
  price: number,
  qty: number,
  dir: 1 | -1,
): MarketEvent => ({
  kind: "trade",
  t,
  price,
  qty,
  side: dir,
});
const timer = (t: number): MarketEvent => ({ kind: "timer", t });
const twoBars: MarketEvent[] = [
  trade(0, 99, 4, -1),
  trade(1, 102, 8, 1),
  trade(2, 100, 2, 1),
  timer(10),
  trade(11, 101, 6, 1),
  trade(12, 99, 2, -1),
  trade(13, 100, 2, -1),
  timer(20),
];
const thirdBar = (trades: [number, number, 1 | -1][]): MarketEvent[] => [
  ...twoBars,
  ...trades.map(([price, qty, dir], i) => trade(21 + i, price, qty, dir)),
  timer(30),
];

function stream(
  slug: string,
  title: string,
  extra: ParamSpec[],
  events: MarketEvent[],
  atTimers: (number | null)[],
  f: (c: Closed, p: Params) => Output & { state?: Partial<Memory> },
): Demo {
  const params = [K, HALF, ...extra];
  let timers = 0;
  const values = events.map((e) =>
    e.kind === "timer" ? atTimers[timers++] : null,
  );
  return {
    kind: "stream",
    id: `footprint/${slug}`,
    title,
    params,
    init: emptyMemory,
    step(state: Memory, event: MarketEvent, p: Params) {
      if (event.kind === "gap")
        return { state: emptyMemory(), value: null, vars: { reset: "gap" } };
      if (event.kind === "trade") {
        const [b, s] = state.bar.levels[event.price] ?? [0, 0];
        const levels: Levels = {
          ...state.bar.levels,
          [event.price]: [
            b + (event.side === 1 ? event.qty : 0),
            s + (event.side === -1 ? event.qty : 0),
          ],
        };
        const bar = {
          levels,
          open: state.bar.open ?? event.price,
          close: event.price,
        };
        return {
          state: { ...state, bar },
          value: null,
          vars: { unknownSide: event.side === 0 ? event.qty : 0 },
        };
      }
      if (event.kind !== "timer") return { state, value: null, vars: {} };
      const closed = closeBar(state, p);
      if (!closed) return { state, value: null, vars: {} };
      const result = f(closed, p);
      return {
        state: { ...closed.state, ...result.state },
        value: result.value,
        vars: result.vars,
      };
    },
    example: {
      events,
      params: Object.fromEntries(params.map((s) => [s.key, s.default])),
      values,
    },
  };
}

const churn = (now: number[], before: number[]) =>
  sum(now.map((v, i) => Math.abs(v - before[i])));

const flag = (
  slug: string,
  title: string,
  mass: "resist" | "support",
  direction: 1 | -1,
  bar: [number, number, 1 | -1][],
) =>
  stream(slug, title, [W, Q], thirdBar(bar), [null, null, 1], (c, p) => {
    const history = c.state[mass];
    const next = { [mass]: [...history, c[mass]].slice(-p.w) };
    if (history.length < p.w)
      return { ...out(null, { mass: c[mass] }), state: next };
    const threshold = quantile(history.slice(-p.w), p.q);
    const up = Math.sign(c.close - c.open);
    return {
      ...out(Number(c[mass] > threshold && up === direction), {
        mass: c[mass],
        threshold,
        barDirection: up,
      }),
      state: next,
    };
  });

const streamDemos: Demo[] = [
  stream(
    "local-volume-churn",
    "Local volume churn",
    [],
    twoBars,
    [null, 5.5],
    (c) => out(c.prev ? churn(c.w.V, c.prev.V) : null, { lambda: c.lambda }),
  ),
  stream(
    "local-delta-churn",
    "Local delta churn",
    [],
    twoBars,
    [null, 6.5],
    (c) => out(c.prev ? churn(c.w.D, c.prev.D) : null, { lambda: c.lambda }),
  ),
  stream(
    "local-nearest-wall-persistence",
    "Dominant wall persistence",
    [],
    twoBars,
    [null, 0],
    (c) => {
      const o = wallOffset(c.w);
      const wall = o === null ? null : c.close + o;
      const before = c.state.wall;
      return {
        ...out(
          wall === null || before === null ? null : Number(wall === before),
          {
            wall,
            previousWall: before,
          },
        ),
        state: { wall },
      };
    },
  ),
  stream(
    "local-dominant-side-persistence",
    "Dominant side persistence",
    [],
    twoBars,
    [null, 1],
    (c) => {
      const dominant = Number(c.resist > c.support);
      const before = c.state.dominant;
      return {
        ...out(before === null ? null : Number(before === dominant), {
          resist: c.resist,
          support: c.support,
          dominant,
        }),
        state: { dominant },
      };
    },
  ),
  stream(
    "local-sign-stability",
    "EWMA of local sign stability",
    [],
    twoBars,
    [null, 0.6],
    (c) => {
      if (!c.prev) return out(null);
      const signs = c.w.D.map((d, i) => [
        Math.sign(d),
        Math.sign(c.prev!.D[i]),
      ]);
      const same = signs.filter(([a, b]) => a === b).length;
      const active = signs.filter(([a, b]) => a !== 0 || b !== 0);
      const raw = same / signs.length;
      const old = c.state.signEwma;
      const signEwma = old === null ? raw : old + c.lambda * (raw - old);
      return {
        ...out(signEwma, {
          raw,
          activeOnly: active.length
            ? active.filter(([a, b]) => a === b).length / active.length
            : null,
        }),
        state: { signEwma },
      };
    },
  ),
  stream(
    "local-imbalance-magnitude",
    "EWMA of local imbalance magnitude",
    [EPS],
    twoBars,
    [7 / 8, (7 / 8 + 15 / 19) / 2],
    (c, p) => {
      const raw = sum(c.w.A) / (sum(c.w.V) + p.eps);
      const old = c.state.imbalanceEwma;
      const imbalanceEwma = old === null ? raw : old + c.lambda * (raw - old);
      return { ...out(imbalanceEwma, { raw }), state: { imbalanceEwma } };
    },
  ),
  stream(
    "local-delta-bar-agreement",
    "Local delta and bar direction agreement",
    [],
    twoBars,
    [1, -1],
    (c) => {
      const delta = Math.sign(sum(c.w.D));
      const bar = Math.sign(c.close - c.open);
      return out(delta * bar || 0, { netDelta: sum(c.w.D), barDirection: bar });
    },
  ),
  flag(
    "local-resistance-up-bar",
    "Strong buy volume above, up bar",
    "resist",
    1,
    [
      [100, 1, -1],
      [102, 20, 1],
      [101, 1, 1],
    ],
  ),
  flag(
    "local-resistance-down-bar",
    "Strong buy volume above, down bar",
    "resist",
    -1,
    [
      [102, 20, 1],
      [101, 1, -1],
    ],
  ),
  flag(
    "local-support-down-bar",
    "Strong sell volume below, down bar",
    "support",
    -1,
    [
      [101, 1, 1],
      [99, 20, -1],
      [100, 1, -1],
    ],
  ),
  flag(
    "local-support-up-bar",
    "Strong sell volume below, up bar",
    "support",
    1,
    [
      [99, 20, -1],
      [100, 1, 1],
    ],
  ),
];

export const demos: Demo[] = [...spatialDemos, ...streamDemos];
