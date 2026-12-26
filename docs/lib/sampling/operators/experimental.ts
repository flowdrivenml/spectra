// Experimental constructions: research proposals for discussion, with no claim
// of originality or usefulness. Website demonstration code only.
import type {
  Book,
  Decision,
  Level,
  MarketEvent,
  Operator,
  Venue,
} from "../types";

const none = { value: null, threshold: null };

const twoSidedVolume: Operator<{
  /** Price -> [buy volume, sell volume] inside the open bar. */
  levels: Record<string, [number, number]>;
  overlap: number;
}> = {
  id: "two-sided-volume",
  name: "Two-sided volume-at-price bars",
  category: "Experimental",
  summary:
    "Closes when buy- and sell-initiated volume overlapping at identical prices reaches Q.",
  inputs: ["trades"],
  provenance: "Experimental Spectra construction",
  docs: "/features/sampling/two-sided-volume-bars/",
  statistic: "Overlapping volume M",
  params: [
    {
      key: "Q",
      symbol: "Q",
      label: "Overlap threshold",
      type: "integer",
      min: 1,
      max: 1000,
      step: 1,
      default: 20,
      unit: "units",
      meaning: "Overlapping volume that closes a bar.",
      raising: "Fewer, longer bars.",
    },
  ],
  init: () => ({ levels: {}, overlap: 0 }),
  step(state, event, { Q }) {
    const detail: Record<string, number | string> = {};
    if (event.kind === "trade" && event.venue !== "B") {
      if (event.side === 0) detail.ignored = "unknown side";
      else {
        const level = (state.levels[event.price] ??= [0, 0]);
        const before = Math.min(...level);
        level[event.side === 1 ? 0 : 1] += event.qty;
        const delta = Math.min(...level) - before;
        state.overlap += delta;
        Object.assign(detail, {
          price: event.price,
          B: level[0],
          S: level[1],
          delta,
        });
      }
    }
    detail.levels = Object.keys(state.levels).length;
    return {
      value: state.overlap,
      threshold: Q,
      close: state.overlap >= Q ? "overlap reached Q" : undefined,
      detail,
    };
  },
  reset(state) {
    state.levels = {};
    state.overlap = 0;
  },
  invalidate(state) {
    this.reset(state, {});
  },
  example: {
    params: { Q: 5 },
    events: (
      [
        [101, 4, 1],
        [102, 3, 1],
        [101, 2, -1],
        [101, 5, 0],
        [102, 1, -1],
        [101, 6, -1],
        [100, 4, -1],
        [100, 9, 1],
        [100, 3, 1],
        [100, 8, -1],
      ] as const
    ).map(([price, qty, side], i) => ({
      kind: "trade" as const,
      t: i * 100,
      price,
      qty,
      side,
    })),
    closes: [5, 9],
  },
};

/** A quote is usable when both sides exist and it is not locked or crossed. */
const usable = (book?: Book): book is Book =>
  !!book?.bids.length &&
  !!book.asks.length &&
  book.asks[0][0] > book.bids[0][0];

const isBook = (event: MarketEvent, venue: Venue) =>
  event.kind === "book" && (event.venue ?? "A") === venue;

const quote = (
  t: number,
  bid: number,
  ask: number,
  venue?: Venue,
): MarketEvent => ({
  kind: "book",
  t,
  venue,
  bids: [[bid, 10]],
  asks: [[ask, 10]],
});

type Episode = {
  /** Continuous: has a normal spread been seen since the last gap? */
  phase: "unarmed" | "armed" | "stressed";
  // Episode-local.
  peak: number;
  previous: number;
  since: number;
  above: number;
};

const spreadRecovery: Operator<Episode> = {
  id: "spread-recovery",
  name: "Spread recovery bars",
  category: "Experimental",
  summary:
    "One bar per episode in which the spread widens to H or more and then recovers to L or less.",
  inputs: ["book"],
  provenance: "Experimental Spectra construction",
  docs: "/features/sampling/spread-recovery-bars/",
  statistic: "Spread in ticks",
  // The two ranges do not overlap, which enforces L < H.
  params: [
    {
      key: "L",
      symbol: "L",
      label: "Normal spread",
      type: "integer",
      min: 1,
      max: 2,
      step: 1,
      default: 1,
      unit: "ticks",
      meaning: "Spread at or below which the market counts as normal.",
      raising: "Recovery is declared earlier.",
    },
    {
      key: "H",
      symbol: "H",
      label: "Stressed spread",
      type: "integer",
      min: 3,
      max: 20,
      step: 1,
      default: 3,
      unit: "ticks",
      meaning: "Spread at or above which an episode starts.",
      raising: "Fewer episodes, only wider ones.",
    },
  ],
  init: () => ({
    phase: "unarmed",
    peak: 0,
    previous: 0,
    since: 0,
    above: 0,
  }),
  step(state, event, { L, H }, market) {
    const book = market.books.A;
    const spread = usable(book) ? book.asks[0][0] - book.bids[0][0] : null;
    let close: string | undefined;
    // Only a quote update can change the state.
    if (isBook(event, "A") && spread !== null) {
      if (state.phase === "stressed") {
        if (state.previous >= H) state.above += event.t - state.since;
        state.peak = Math.max(state.peak, spread);
        if (spread <= L) {
          close = "spread recovered";
          state.phase = "armed";
        }
      } else if (state.phase === "armed" && spread >= H) {
        state.phase = "stressed";
        state.peak = spread;
        state.above = 0;
      } else if (spread <= L) state.phase = "armed";
      state.previous = spread;
      state.since = event.t;
    }
    const inside = state.phase === "stressed" || close !== undefined;
    return {
      value: spread,
      threshold: inside ? L : H,
      close,
      include: inside ? undefined : false,
      detail: {
        phase: close ? "recovered" : state.phase,
        ...(spread === null && { quote: "invalid" }),
        ...(inside && { peak: state.peak, msAtOrAboveH: state.above }),
      },
    };
  },
  reset(state) {
    state.peak = 0;
    state.above = 0;
  },
  invalidate(state) {
    state.phase = "unarmed";
    this.reset(state, {});
  },
  example: {
    params: { L: 1, H: 3 },
    events: [
      quote(0, 100, 101),
      { kind: "trade", t: 100, price: 101, qty: 1, side: 1 },
      quote(200, 100, 103),
      { kind: "trade", t: 300, price: 100, qty: 2, side: -1 },
      quote(400, 99, 104),
      quote(500, 100, 102),
      quote(600, 100, 101),
      quote(700, 100, 102),
      quote(800, 100, 104),
      quote(900, 101, 102),
    ],
    closes: [6, 9],
  },
};

/**
 * Displayed cost, in ticks beyond the best price, of taking Q units from one
 * side. null when the visible levels hold less than Q: never extrapolated.
 */
export function sweepCost(levels: Level[], Q: number): number | null {
  let left = Q;
  let cost = 0;
  for (const [price, size] of levels) {
    const take = Math.min(size, left);
    cost += Math.abs(price - levels[0][0]) * take;
    left -= take;
    if (left === 0) return cost / Q;
  }
  return null;
}

type Costs = [ask: number, bid: number];

const liquidityCost: Operator<{
  /** Continuous: costs of the latest quote, null if it cannot fill Q. */
  current: Costs | null;
  /** Bar-local reference. */
  anchor: Costs | null;
}> = {
  id: "liquidity-cost",
  name: "Liquidity cost displacement bars",
  category: "Experimental",
  summary:
    "Closes when the displayed cost of taking Q units moves K ticks from its value at the bar's opening.",
  inputs: ["book"],
  provenance: "Experimental Spectra construction",
  docs: "/features/sampling/liquidity-cost-bars/",
  statistic: "Cost displacement in ticks",
  params: [
    {
      key: "Q",
      symbol: "Q",
      label: "Reference quantity",
      type: "integer",
      min: 1,
      max: 1000,
      step: 1,
      default: 10,
      unit: "units",
      meaning: "Quantity whose displayed execution cost is measured.",
      raising: "Looks deeper into the book; more quotes become invalid.",
    },
    {
      key: "K",
      symbol: "K",
      label: "Displacement threshold",
      type: "number",
      min: 0.1,
      max: 20,
      step: 0.1,
      default: 1,
      unit: "ticks",
      meaning: "Change in cost, on either side, that closes a bar.",
      raising: "Fewer, longer bars.",
    },
  ],
  init: () => ({ current: null, anchor: null }),
  step(state, event, { Q, K }, market): Decision {
    if (isBook(event, "A")) {
      const book = market.books.A!;
      const ask = sweepCost(book.asks, Q);
      const bid = sweepCost(book.bids, Q);
      state.current = ask === null || bid === null ? null : [ask, bid];
      state.anchor ??= state.current;
    }
    const { current, anchor } = state;
    if (!current || !anchor)
      return {
        value: null,
        threshold: K,
        detail: { state: anchor ? "insufficient depth" : "no reference" },
      };
    const ask = Math.abs(current[0] - anchor[0]);
    const bid = Math.abs(current[1] - anchor[1]);
    const value = Math.max(ask, bid);
    return {
      value,
      threshold: K,
      positive: ask,
      negative: bid,
      close:
        isBook(event, "A") && value >= K
          ? `${ask >= K && bid >= K ? "both sides" : ask >= K ? "ask" : "bid"} cost displaced`
          : undefined,
      detail: {
        askCost: current[0],
        bidCost: current[1],
        askRef: anchor[0],
        bidRef: anchor[1],
      },
    };
  },
  // The quote in force at the boundary opens the next bar.
  reset(state) {
    state.anchor = state.current;
  },
  invalidate(state) {
    state.current = null;
    state.anchor = null;
  },
  example: (() => {
    const book = (t: number, bids: Level[], asks: Level[]): MarketEvent => ({
      kind: "book",
      t,
      bids,
      asks,
    });
    const deep: Level[] = [
      [100, 10],
      [99, 10],
    ];
    const thin: Level[] = [
      [101, 2],
      [102, 4],
      [103, 10],
    ];
    return {
      params: { Q: 10, K: 1 },
      events: [
        book(0, deep, [
          [101, 10],
          [102, 10],
        ]),
        book(100, deep, [
          [101, 5],
          [102, 10],
        ]),
        { kind: "trade", t: 200, price: 101, qty: 3, side: 1 },
        book(300, deep, thin),
        book(
          400,
          [
            [100, 5],
            [99, 10],
          ],
          thin,
        ),
        book(
          500,
          [
            [100, 4],
            [99, 3],
          ],
          [[101, 10]],
        ),
        book(
          600,
          [
            [100, 2],
            [99, 8],
          ],
          [
            [101, 10],
            [102, 10],
          ],
        ),
      ],
      closes: [3, 6],
    };
  })(),
};

const crossVenueDivergence: Operator<{
  /** Continuous: cleared only by closing or by a gap. */
  armed: boolean;
}> = {
  id: "cross-venue-divergence",
  name: "Cross-venue divergence bars",
  category: "Experimental",
  summary:
    "Closes when the mid-prices of two venues diverge to H basis points, after having agreed within L.",
  inputs: ["book", "two venues"],
  provenance: "Experimental Spectra construction",
  docs: "/features/sampling/cross-venue-divergence-bars/",
  statistic: "Mid divergence in bps",
  // The two ranges do not overlap, which enforces L < H.
  params: [
    {
      key: "L",
      symbol: "L",
      label: "Rearm level",
      type: "number",
      min: 0,
      max: 10,
      step: 0.5,
      default: 5,
      unit: "bps",
      meaning: "Divergence at or below which the next boundary is armed.",
      raising: "Rearms more easily.",
    },
    {
      key: "H",
      symbol: "H",
      label: "Trigger level",
      type: "number",
      min: 10.5,
      max: 500,
      step: 0.5,
      default: 15,
      unit: "bps",
      meaning: "Divergence at or above which an armed bar closes.",
      raising: "Fewer boundaries, only larger disagreements.",
    },
    {
      key: "maxAge",
      symbol: "a",
      label: "Freshness limit",
      type: "integer",
      min: 1,
      max: 60000,
      step: 1,
      default: 1000,
      unit: "ms",
      meaning: "Oldest quote that may be compared.",
      raising: "More comparisons, against staler quotes.",
    },
  ],
  init: () => ({ armed: false }),
  step(state, event, { L, H, maxAge }, market): Decision {
    if (event.kind !== "book") return { ...none, detail: {} };
    const { A, B } = market.books;
    if (!usable(A) || !usable(B))
      return { ...none, detail: { state: "quote missing or invalid" } };
    const ages = [event.t - A.t, event.t - B.t];
    const detail: Record<string, number | string> = {
      ageA: ages[0],
      ageB: ages[1],
    };
    if (Math.max(...ages) > maxAge)
      return { ...none, detail: { ...detail, state: "stale quote" } };
    const midA = (A.bids[0][0] + A.asks[0][0]) / 2;
    const midB = (B.bids[0][0] + B.asks[0][0]) / 2;
    // Written as a difference so that equal mids give exactly zero.
    const value = (1e4 * Math.abs(midA - midB)) / midB;
    const threshold = state.armed ? H : L;
    const fire = state.armed && value >= H;
    if (fire) state.armed = false;
    else if (value <= L) state.armed = true;
    return {
      value,
      threshold,
      close: fire ? "divergence reached H" : undefined,
      detail: { ...detail, midA, midB, armed: state.armed ? "yes" : "no" },
    };
  },
  reset() {},
  invalidate(state) {
    state.armed = false;
  },
  example: {
    params: { L: 5, H: 15, maxAge: 1000 },
    events: [
      quote(0, 1000, 1001, "A"),
      quote(0, 1000, 1001, "B"),
      quote(100, 1001, 1002, "A"),
      { kind: "trade", t: 200, venue: "A", price: 1002, qty: 2, side: 1 },
      quote(300, 1002, 1003, "A"),
      quote(400, 1003, 1004, "A"),
      quote(500, 1003, 1004, "B"),
      quote(1800, 1001, 1002, "B"),
      quote(1900, 1003, 1004, "A"),
    ],
    closes: [4, 8],
  },
};

export const experimental: Operator[] = [
  twoSidedVolume,
  spreadRecovery,
  liquidityCost,
  crossVenueDivergence,
];
