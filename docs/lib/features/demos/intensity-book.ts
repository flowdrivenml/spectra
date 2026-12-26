// Book-derived rate demonstrations (family "intensity").
import type { Level } from "../../sampling/types";
import type { MarketEvent } from "../../sampling/types";
import type { Demo, Output } from "../types";
import { LN2, decay, halfLife, param, stream } from "./intensity-shared";

const book = (
  t: number,
  bids: Level[],
  asks: Level[] = [[101, 10]],
): MarketEvent => ({ kind: "book", t, bids, asks });

type Refill = {
  last: number | null;
  c: number;
  best: [number, number] | null;
  depleted: { price: number; ref: number; t: number } | null;
};

type Removal = {
  last: number | null;
  c: number;
  bids: Level[];
  asks: Level[];
};

/**
 * Displayed quantity that disappeared, over prices visible in both snapshots:
 * at or better than the worse of the two deepest prices.
 */
function removed(prev: Level[], next: Level[], direction: 1 | -1) {
  if (!prev.length || !next.length) return 0;
  const edge =
    direction *
    Math.max(
      direction * prev[prev.length - 1][0],
      direction * next[next.length - 1][0],
    );
  const now = new Map(next);
  return prev.reduce(
    (total, [price, size]) =>
      direction * price >= direction * edge
        ? total + Math.max(0, size - (now.get(price) ?? 0))
        : total,
    0,
  );
}

export const bookDemos: Demo[] = [
  stream<Refill>({
    id: "intensity/liquidity-refresh-rate",
    title: "Refills of the best bid",
    params: [
      halfLife("s", 1),
      param(
        "delta",
        "δ",
        "Depletion fraction",
        0.5,
        0.05,
        1,
        0.05,
        "",
        "Share of the reference size that must disappear.",
        "Only deeper depletions count.",
      ),
      param(
        "rho",
        "ρ",
        "Restoration fraction",
        0.8,
        0.05,
        2,
        0.05,
        "",
        "Share of the reference size that must return.",
        "Fewer refills qualify.",
      ),
      param(
        "tau",
        "τ",
        "Refill window",
        1,
        0.01,
        60,
        0.01,
        "s",
        "Longest delay from depletion to refill.",
        "Slower refills qualify.",
      ),
    ],
    init: () => ({ last: null, c: 0, best: null, depleted: null }),
    step(s, e, p) {
      let c = s.last === null ? 0 : s.c * decay(e.t - s.last, p.h);
      let { best, depleted } = s;
      let refill = 0;
      if (e.kind === "book" && e.bids.length) {
        const [price, size] = e.bids[0];
        if (depleted && e.t - depleted.t > p.tau * 1000) depleted = null;
        if (depleted && price === depleted.price) {
          if (size >= p.rho * depleted.ref) {
            refill = 1;
            depleted = null;
          }
        } else if (
          !depleted &&
          best &&
          price === best[0] &&
          size <= (1 - p.delta) * best[1]
        ) {
          depleted = { price, ref: best[1], t: e.t };
        }
        best = [price, size];
      }
      c += refill;
      return {
        state: { last: e.t, c, best, depleted },
        value: (c * LN2) / p.h,
        vars: { refill, depleted: depleted ? "yes" : "no" },
      };
    },
    example: {
      events: [
        book(0, [[100, 10]]),
        book(500, [[100, 3]]),
        book(1000, [[100, 9]]),
        book(2000, [[100, 9]]),
      ],
      params: { h: 1, delta: 0.5, rho: 0.8, tau: 1 },
      values: [0, 0, LN2, LN2 / 2],
    },
  }),
  stream<Removal>({
    id: "intensity/observed-removal-rate",
    title: "Displayed quantity removed per second",
    params: [halfLife()],
    init: () => ({ last: null, c: 0, bids: [], asks: [] }),
    step(s, e, p) {
      let c = s.last === null ? 0 : s.c * decay(e.t - s.last, p.h);
      let { bids, asks } = s;
      let q = 0;
      if (e.kind === "book") {
        q = removed(bids, e.bids, 1) + removed(asks, e.asks, -1);
        bids = e.bids;
        asks = e.asks;
      }
      c += q;
      return {
        state: { last: e.t, c, bids, asks },
        value: (c * LN2) / p.h,
        vars: { removed: q },
      };
    },
    example: {
      events: [
        book(0, [
          [100, 10],
          [99, 5],
        ]),
        book(1000, [
          [100, 6],
          [99, 8],
        ]),
        book(2000, [
          [99, 8],
          [98, 4],
        ]),
      ],
      params: { h: 1 },
      values: [0, 4 * LN2, 8 * LN2],
    },
  }),
];
