import { decayFactor } from "../spatial-memory";
import { displayedAt, best, midOf } from "./spatial-state";
import type {
  Demo,
  Profile,
  SequenceDemo,
  SpatialDemo,
  StreamDemo,
} from "../types";
import type { Level as BookLevel, MarketEvent } from "../../sampling/types";
import { ID, param, type Result } from "./support-structure-common";

type Trade = Extract<MarketEvent, { kind: "trade" }>;
type Books = { bids: BookLevel[]; asks: BookLevel[] };
const snap = (
  t: number,
  bids: [number, number][],
  asks: [number, number][],
): MarketEvent => ({ kind: "book", t, bids, asks });
const trade = (
  t: number,
  price: number,
  qty: number,
  side: 1 | -1,
): MarketEvent => ({ kind: "trade", t, price, qty, side });

/** Refilled executed size at one hit quote between two books, or null. */
function refill(
  prev: Books,
  next: Books,
  s: 1 | -1,
  executed: number,
  price: number,
) {
  const name = s === 1 ? "ask" : "bid";
  const before = displayedAt(s === 1 ? prev.asks : prev.bids, price, name);
  const after = displayedAt(s === 1 ? next.asks : next.bids, price, name);
  if (before === null || after === null) return null;
  return {
    before,
    after,
    r: Math.min(executed, Math.max(0, after - before + executed)),
  };
}
const hit = (book: Books, s: 1 | -1) =>
  best(s === 1 ? book.asks : book.bids, s === 1 ? "ask" : "bid");

type Gated = { book: Books | null; pending: Trade[]; sigma: number };
const gated: StreamDemo<Gated> = {
  kind: "stream",
  id: ID + "gated-absorption",
  title: "Gated absorbed quantity of the trades between two books",
  params: [
    param(
      "eps",
      "\\varepsilon",
      "Scale floor",
      0.5,
      [0.05, 5, 0.05],
      "ticks",
      "Added to the mid-change scale.",
      "A given adverse move is penalised less.",
    ),
    param(
      "alpha",
      "\\alpha",
      "Scale weight",
      0.5,
      [0.05, 1, 0.05],
      "none",
      "Weight of the newest mid change in the scale.",
      "The scale reacts faster.",
    ),
    param(
      "lambda",
      "\\lambda",
      "Replenishment weight",
      0.5,
      [0, 1, 0.05],
      "none",
      "0 ignores refill, 1 requires it.",
      "Unrefilled executions score less.",
    ),
    param(
      "response",
      "g_r",
      "Response gate on",
      1,
      [0, 1, 1],
      "none",
      "0 sets the response gate to 1.",
      "Switches the gate on.",
    ),
    param(
      "depth",
      "g_d",
      "Depth gate on",
      1,
      [0, 1, 1],
      "none",
      "0 sets the depth gate to 1.",
      "Switches the gate on.",
    ),
  ],
  init: () => ({ book: null, pending: [], sigma: 0 }),
  step(state, event, p) {
    const none = { state, value: null, vars: {} };
    if (event.kind === "gap")
      return { ...none, state: { book: null, pending: [], sigma: 0 } };
    if (event.kind === "trade") {
      if (
        !state.book ||
        event.side === 0 ||
        event.price !== hit(state.book, event.side)
      )
        return none;
      return {
        ...none,
        state: { ...state, pending: [...state.pending, event] },
      };
    }
    if (event.kind !== "book") return none;
    const book = { bids: event.bids, asks: event.asks };
    const m1 = midOf(event.bids, event.asks);
    const m0 = state.book ? midOf(state.book.bids, state.book.asks) : null;
    if (m1 === null)
      return {
        ...none,
        state: { book: null, pending: [], sigma: state.sigma },
      };
    if (!state.book || m0 === null)
      return { ...none, state: { ...state, book, pending: [] } };
    const dm = m1 - m0;
    let total: number | null = null;
    const vars: Record<string, number | string | null> = {
      midChange: dm,
      scale: state.sigma,
    };
    for (const s of [1, -1] as const) {
      const executed = state.pending
        .filter((t) => t.side === s)
        .reduce((a, t) => a + t.qty, 0);
      const price = hit(state.book, s);
      if (!executed || price === null) continue;
      const fill = refill(state.book, book, s, executed, price);
      if (!fill || fill.before <= 0) continue;
      const response = p.response
        ? Math.exp(-Math.max(0, s * dm) / (state.sigma + p.eps))
        : 1;
      const depth = p.depth ? Math.min(1, fill.after / fill.before) : 1;
      const replenishment = 1 - p.lambda + p.lambda * (fill.r / executed);
      const a = executed * response * depth * replenishment;
      total = (total ?? 0) + a;
      const at = s === 1 ? "ask" : "bid";
      Object.assign(vars, {
        [at + "Executed"]: executed,
        [at + "Response"]: response,
        [at + "Depth"]: depth,
        [at + "Replenishment"]: replenishment,
        [at + "Absorbed"]: a,
      });
    }
    const sigma = (1 - p.alpha) * state.sigma + p.alpha * Math.abs(dm);
    return { state: { book, pending: [], sigma }, value: total, vars };
  },
  example: {
    events: [
      snap(0, [[99, 20]], [[101, 20]]),
      trade(50, 101, 10, 1),
      snap(100, [[99, 20]], [[101, 15]]),
      trade(120, 101, 5, 1),
      trade(120, 101, 5, 1),
      snap(200, [[100, 8]], [[101, 15]]),
    ],
    params: { eps: 0.5, alpha: 0.5, lambda: 0.5, response: 1, depth: 1 },
    values: [null, null, 5.625, null, null, 10 * Math.exp(-1)],
  },
};

type Stored = {
  book: Books | null;
  e: number;
  m: number;
  t: number;
  seen: boolean;
};
const absorbed: StreamDemo<Stored> = {
  kind: "stream",
  id: ID + "absorbed-volume",
  title: "Decayed refilled executions at one price",
  params: [
    param(
      "price",
      "p",
      "Price",
      99,
      [1, 2000, 1],
      "ticks",
      "The fixed absolute price.",
      "Watches a higher price.",
    ),
    param(
      "side",
      "s",
      "Aggressor: -1 sells into bids, 1 buys into asks",
      -1,
      [-1, 1, 2],
      "none",
      "Which absorbed flow is stored.",
      "Switches to buyer-initiated.",
    ),
    param(
      "half",
      "h",
      "Half-life",
      60,
      [1, 3600, 1],
      "s",
      "Memory of the stored quantity.",
      "Longer memory.",
    ),
  ],
  init: () => ({ book: null, e: 0, m: 0, t: 0, seen: false }),
  step(state, event, { price, side, half }) {
    const s = side === 1 ? 1 : -1;
    const m = state.m * decayFactor(event.t - state.t, half * 1000);
    const next: Stored = { ...state, m, t: event.t };
    let r: number | null = null;
    if (event.kind === "gap") Object.assign(next, { book: null, e: 0 });
    if (
      event.kind === "trade" &&
      state.book &&
      event.side === s &&
      event.price === price
    )
      next.e += event.qty;
    if (event.kind === "book") {
      const book = { bids: event.bids, asks: event.asks };
      if (state.book)
        r = refill(state.book, book, s, state.e, price)?.r ?? null;
      Object.assign(next, { book, e: 0, m: m + (r ?? 0), seen: true });
    }
    return {
      state: next,
      value: next.seen ? next.m : null,
      vars: { pendingExecuted: next.e, refilledNow: r, stored: next.m },
    };
  },
  example: {
    events: [
      snap(0, [[99, 10]], [[101, 10]]),
      trade(100, 99, 6, -1),
      snap(200, [[99, 8]], [[101, 10]]),
      { kind: "timer", t: 60200 },
    ],
    params: { price: 99, side: -1, half: 60 },
    values: [0, 0, 4, 2],
  },
};

const mass = (price: number, buy: number, sell: number) => ({
  price,
  buy,
  sell,
});
const pick = (l: Profile["levels"][number], side: number) =>
  side === 0 ? l.buy + l.sell : side > 0 ? l.buy : l.sell;
const sideParam = (value: number) =>
  param(
    "side",
    "c",
    "Column: -1 sell, 0 both, 1 buy",
    value,
    [-1, 1, 1],
    "none",
    "Buy holds buyer-initiated volume absorbed by asks, sell the reverse.",
    "Moves towards the buy column.",
  );

const concentration: SpatialDemo = {
  kind: "spatial",
  id: ID + "absorption-concentration",
  title: "Concentration of absorbed volume across prices",
  params: [sideParam(-1)],
  compute(profile, { side }): Result {
    const m = profile.levels.map((l) => pick(l, side));
    const total = m.reduce((a, b) => a + b, 0);
    if (!total) return { value: null, vars: { total } };
    const perLevel = m.map((x) => x / total);
    const value = perLevel.reduce((a, s) => a + s * s, 0);
    return { value, perLevel, vars: { total, effectivePrices: 1 / value } };
  },
  example: {
    profile: {
      close: 100,
      levels: [
        mass(97, 0, 2),
        mass(98, 0, 12),
        mass(99, 0, 6),
        mass(101, 5, 0),
      ],
    },
    params: { side: -1 },
    value: 0.46,
  },
};

const shelf: SpatialDemo = {
  kind: "spatial",
  id: ID + "absorption-shelf",
  title: "Strength of the shelf around the largest absorbed volume",
  params: [
    param(
      "f",
      "f",
      "Fraction of the peak",
      0.5,
      [0.05, 1, 0.05],
      "none",
      "Neighbouring ticks belong at this fraction of the peak.",
      "Narrower shelf.",
    ),
    sideParam(-1),
  ],
  compute(profile, { f, side }): Result {
    const m = new Map(profile.levels.map((l) => [l.price, pick(l, side)]));
    const at = (p: number) => m.get(p) ?? 0;
    const peak = Math.max(0, ...m.values());
    if (!peak) return { value: null, vars: { peak: null } };
    const top = [...m.keys()]
      .filter((p) => at(p) === peak)
      .sort(
        (a, b) =>
          Math.abs(a - profile.close) - Math.abs(b - profile.close) || a - b,
      )[0];
    let lo = top;
    let hi = top;
    while (at(lo - 1) >= f * peak) lo--;
    while (at(hi + 1) >= f * peak) hi++;
    const perLevel = profile.levels.map((l) =>
      l.price >= lo && l.price <= hi ? at(l.price) : 0,
    );
    const value = perLevel.reduce((a, b) => a + b, 0);
    const center =
      profile.levels.reduce((a, l, i) => a + l.price * perLevel[i], 0) / value;
    return {
      value,
      perLevel,
      vars: {
        lower: lo,
        upper: hi,
        width: hi - lo + 1,
        strength: value,
        center,
      },
    };
  },
  example: {
    profile: {
      close: 101,
      levels: [
        mass(96, 0, 3),
        mass(97, 0, 10),
        mass(98, 0, 16),
        mass(99, 0, 9),
        mass(100, 0, 1),
      ],
    },
    params: { f: 0.5, side: -1 },
    value: 35,
  },
};

type Response = { book: Books | null; x: number; move: number; size: number };
const response: StreamDemo<Response> = {
  kind: "stream",
  id: ID + "price-response-per-quantity",
  title: "Signed mid change per net executed unit",
  params: [],
  init: () => ({ book: null, x: 0, move: 0, size: 0 }),
  step(state, event) {
    const next = { ...state };
    if (event.kind === "gap") Object.assign(next, { book: null, x: 0 });
    if (event.kind === "trade" && state.book) next.x += event.side * event.qty;
    if (event.kind === "book") {
      const m1 = midOf(event.bids, event.asks);
      const m0 = state.book ? midOf(state.book.bids, state.book.asks) : null;
      if (m0 !== null && m1 !== null && state.x !== 0) {
        next.move += Math.sign(state.x) * (m1 - m0);
        next.size += Math.abs(state.x);
      }
      next.book = m1 === null ? null : { bids: event.bids, asks: event.asks };
      next.x = 0;
    }
    const value = next.size > 0 ? next.move / next.size : null;
    return {
      state: next,
      value,
      vars: { pendingNet: next.x, alignedMove: next.move, netSize: next.size },
    };
  },
  example: {
    events: [
      snap(0, [[99, 20]], [[101, 20]]),
      trade(10, 101, 10, 1),
      snap(100, [[99, 20]], [[101, 10]]),
      trade(110, 101, 10, 1),
      snap(200, [[100, 20]], [[102, 10]]),
    ],
    params: {},
    values: [null, null, 0, 0, 0.05],
  },
};

const defense: SequenceDemo = {
  kind: "sequence",
  id: ID + "repeated-defense",
  title: "Consecutive tests that stayed within tolerance",
  inputLabel: "Deepest penetration of each completed test, in ticks",
  params: [
    param(
      "delta",
      "\\delta",
      "Tolerance",
      1,
      [0, 50, 1],
      "ticks",
      "Penetration still counted as held.",
      "More tests count as held.",
    ),
  ],
  compute(input, { delta }) {
    let run = 0;
    let held = 0;
    const series = input.map((d) => {
      run = d <= delta ? run + 1 : 0;
      if (d <= delta) held++;
      return run;
    });
    const value = input.length ? run : null;
    return {
      value,
      series,
      vars: {
        tests: input.length,
        held,
        heldShare: input.length ? held / input.length : null,
      },
    };
  },
  example: { input: [0, 1, 0, 4, 1, 0], params: { delta: 1 }, value: 2 },
};

type Break = { since: number | null; broken: number };
const breakdown: StreamDemo<Break> = {
  kind: "stream",
  id: ID + "absorption-breakdown",
  title: "Confirmed break below a support shelf",
  params: [
    param(
      "lower",
      "L",
      "Shelf lower boundary",
      99,
      [1, 2000, 1],
      "ticks",
      "Lowest price of the shelf.",
      "Raises the shelf.",
    ),
    param(
      "delta",
      "\\delta",
      "Allowed penetration",
      1,
      [0, 50, 1],
      "ticks",
      "The mid must be further than this below the boundary.",
      "Deeper break required.",
    ),
    param(
      "tau",
      "\\tau",
      "Confirmation time",
      500,
      [0, 60000, 100],
      "ms",
      "The condition must hold this long.",
      "Later confirmation.",
    ),
  ],
  init: () => ({ since: null, broken: 0 }),
  step(state, event, { lower, delta, tau }) {
    const next = { ...state };
    // The previous mid held until now, so a spell longer than tau is confirmed
    // even when this event is the one that shows the recovery.
    if (
      event.kind !== "gap" &&
      next.since !== null &&
      event.t - next.since > tau
    )
      next.broken = 1;
    if (event.kind === "gap") next.since = null;
    if (event.kind === "book") {
      const m = midOf(event.bids, event.asks);
      if (m === null || m >= lower - delta) next.since = null;
      else next.since ??= event.t;
    }
    if (next.since !== null && event.t - next.since >= tau) next.broken = 1;
    return {
      state: next,
      value: next.broken,
      vars: { beyondSince: next.since, broken: next.broken },
    };
  },
  example: {
    events: [
      snap(0, [[100, 5]], [[101, 5]]),
      snap(100, [[96, 5]], [[97, 5]]),
      { kind: "timer", t: 400 },
      { kind: "timer", t: 700 },
    ],
    params: { lower: 99, delta: 1, tau: 500 },
    values: [0, 0, 0, 1],
  },
};

export const demos: Demo[] = [
  gated,
  absorbed,
  concentration,
  shelf,
  response,
  defense,
  breakdown,
];
