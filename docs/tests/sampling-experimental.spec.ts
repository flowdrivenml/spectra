import { expect, test } from "@playwright/test";
import { stream } from "../data/market";
import { anyOf } from "../lib/sampling/composite";
import {
  experimental,
  sweepCost,
} from "../lib/sampling/operators/experimental";
import { createRunner, defaults, run } from "../lib/sampling/runner";
import type { Level, MarketEvent, Operator } from "../lib/sampling/types";

const [twoSided, spread, cost, venues] = experimental;

const trade = (
  price: number,
  qty: number,
  side: 1 | -1 | 0,
  t = 0,
): MarketEvent => ({ kind: "trade", t, price, qty, side });
const quote = (
  t: number,
  bid: number,
  ask: number,
  venue?: "A" | "B",
): MarketEvent => ({
  kind: "book",
  t,
  venue,
  bids: [[bid, 100]],
  asks: [[ask, 100]],
});
const gap: MarketEvent = { kind: "gap", t: 0 };
const triggers = (op: Operator, events: MarketEvent[], params = defaults(op)) =>
  run(op, events, params).bars.map((b) => b.triggerSeq);

test("every experimental rule closes on an illustrative scenario", () => {
  const on = {
    "two-sided-volume": "mixed",
    "spread-recovery": "withdrawal",
    "liquidity-cost": "withdrawal",
    "cross-venue-divergence": "divergence",
  } as const;
  for (const op of experimental)
    expect(
      triggers(op, stream(on[op.id as keyof typeof on])).length,
      op.id,
    ).toBeGreaterThan(0);
});

test.describe("two-sided volume", () => {
  test("one-sided flow and trading at different prices never close", () => {
    const events = [trade(101, 900, 1), trade(100, 900, -1)];
    expect(run(twoSided, events, { Q: 1 }).bars).toEqual([]);
  });

  test("a large trade counts only up to the opposite side", () => {
    const events = [trade(100, 3, 1), trade(100, 500, -1)];
    const [bar] = run(twoSided, events, { Q: 2 }).bars;
    expect([bar.statistic, bar.overshoot, bar.volume]).toEqual([3, 1, 503]);
  });

  test("unknown direction adds volume but no overlap", () => {
    const events = [trade(100, 5, 1), trade(100, 5, 0), trade(100, 5, -1)];
    const [bar] = run(twoSided, events, { Q: 5 }).bars;
    expect([bar.triggerSeq, bar.volume, bar.sellVolume]).toEqual([2, 15, 5]);
  });

  test("levels do not survive a boundary or a gap", () => {
    const buy = trade(100, 5, 1);
    const sell = trade(100, 5, -1);
    expect(triggers(twoSided, [buy, sell, sell], { Q: 5 })).toEqual([1]);
    expect(triggers(twoSided, [buy, gap, sell], { Q: 5 })).toEqual([]);
  });
});

test.describe("spread recovery", () => {
  const params = { L: 1, H: 3 };

  test("needs a normal spread before the first episode", () => {
    const events = [quote(0, 100, 105), quote(1, 100, 101)];
    expect(triggers(spread, events, params)).toEqual([]);
  });

  test("thresholds are inclusive and the episode excludes calm events", () => {
    const events = [
      quote(0, 100, 101),
      quote(1, 100, 103),
      quote(1, 100, 101),
      trade(101, 1, 1, 2),
    ];
    const result = run(spread, events, params);
    expect(result.bars.map((b) => [b.firstSeq, b.lastSeq])).toEqual([[1, 2]]);
    expect(result.open).toBeNull();
  });

  test("a locked or crossed quote is not a recovery", () => {
    const events = [
      quote(0, 100, 101),
      quote(1, 100, 104),
      quote(2, 101, 101),
      quote(3, 102, 101),
    ];
    expect(triggers(spread, events, params)).toEqual([]);
  });

  test("an incomplete recovery is not emitted, and a gap disarms", () => {
    const events = [
      quote(0, 100, 101),
      quote(1, 100, 104),
      gap,
      quote(2, 100, 104),
      quote(3, 100, 101),
    ];
    const result = run(spread, events, params);
    expect(result.bars).toEqual([]);
    expect(result.discarded).toBe(1);
  });
});

test.describe("liquidity cost", () => {
  const book = (t: number, asks: Level[]): MarketEvent => ({
    kind: "book",
    t,
    bids: [[100, 100]],
    asks,
  });

  test("consumes the final level partially and never extrapolates", () => {
    const asks: Level[] = [
      [101, 2],
      [102, 4],
      [103, 10],
    ];
    expect(sweepCost(asks, 2)).toBe(0);
    expect(sweepCost(asks, 10)).toBe(1.2);
    expect(sweepCost(asks, 16)).toBe((4 + 20) / 16);
    expect(sweepCost(asks, 17)).toBeNull();
    expect(sweepCost([], 1)).toBeNull();
  });

  test("equality closes; insufficient depth does not", () => {
    const first = book(0, [[101, 10]]);
    const exact = book(1, [
      [101, 5],
      [103, 5],
    ]);
    const short = book(1, [[101, 9]]);
    expect(triggers(cost, [first, exact], { Q: 10, K: 1 })).toEqual([1]);
    const result = run(cost, [first, short], { Q: 10, K: 1 });
    expect(result.bars).toEqual([]);
    expect(result.steps[1].value).toBeNull();
  });

  test("the reference moves to the closing quote; a gap clears it", () => {
    const near = book(0, [[101, 10]]);
    const far = book(1, [
      [101, 5],
      [103, 5],
    ]);
    const params = { Q: 10, K: 1 };
    expect(triggers(cost, [near, far, far, near], params)).toEqual([1, 3]);
    expect(triggers(cost, [near, gap, far], params)).toEqual([]);
  });
});

test.describe("cross-venue divergence", () => {
  const params = { L: 5, H: 15, maxAge: 100 };

  test("one boundary per excursion until rearmed", () => {
    const events = [
      quote(0, 1000, 1001, "A"),
      quote(0, 1000, 1001, "B"),
      quote(1, 1005, 1006, "A"),
      quote(2, 1006, 1007, "A"),
      quote(3, 1000, 1001, "A"),
      quote(4, 1005, 1006, "A"),
    ];
    expect(triggers(venues, events, params)).toEqual([2, 5]);
  });

  test("a quote exactly at the age limit is fresh, one older is not", () => {
    const start = [quote(0, 1000, 1001, "A"), quote(0, 1000, 1001, "B")];
    const at = (t: number) => [...start, quote(t, 1005, 1006, "A")];
    expect(triggers(venues, at(100), params)).toEqual([2]);
    expect(triggers(venues, at(101), params)).toEqual([]);
  });

  test("uses only quotes already received", () => {
    const events = [quote(0, 1005, 1006, "A"), quote(1, 1000, 1001, "B")];
    expect(run(venues, events.slice(0, 1), params).steps[0].value).toBeNull();
  });

  test("a gap on either venue requires rearming", () => {
    const events: MarketEvent[] = [
      quote(0, 1000, 1001, "A"),
      quote(0, 1000, 1001, "B"),
      { kind: "gap", t: 1, venue: "B" },
      quote(2, 1005, 1006, "B"),
    ];
    expect(triggers(venues, events, params)).toEqual([]);
  });
});

/** Closes every `n` trades: a minimal child for composition tests. */
const every = (id: string): Operator<{ n: number }> => ({
  ...(twoSided as unknown as Operator<{ n: number }>),
  id,
  params: [{ ...twoSided.params[0], key: "n" }],
  init: () => ({ n: 0 }),
  step(state, event, { n }) {
    if (event.kind === "trade") state.n++;
    return {
      value: state.n,
      threshold: n,
      close: state.n >= n ? "count" : undefined,
    };
  },
  reset(state) {
    state.n = 0;
  },
  invalidate(state) {
    state.n = 0;
  },
});

test.describe("anyOf", () => {
  const rule = anyOf(every("x"), every("y"));
  const events = Array.from({ length: 6 }, (_, i) => trade(100, 1, 1, i));

  test("either child closes, all reset, and the reason names which", () => {
    const { bars } = run(rule, events, { a_n: 2, b_n: 3 });
    // y is reset by each of x's closures, so it never reaches three.
    expect(bars.map((b) => [b.triggerSeq, b.reason])).toEqual([
      [1, "x: count"],
      [3, "x: count"],
      [5, "x: count"],
    ]);
  });

  test("simultaneous triggers emit one bar and report both", () => {
    const { bars } = run(rule, events, { a_n: 3, b_n: 3 });
    expect(bars.map((b) => b.reason)).toEqual([
      "x: count; y: count",
      "x: count; y: count",
    ]);
    expect(bars[0].statistic).toBe(1);
  });

  test("validates child parameters and resumes from a checkpoint", () => {
    expect(() => createRunner(rule, { a_n: 0, b_n: 1 })).toThrow();
    const combined = anyOf(twoSided, cost);
    const tape = stream("mixed");
    const params = defaults(combined);
    const first = createRunner(combined, params);
    const bars = tape.slice(0, 200).map((e) => first.push(e));
    const second = createRunner(
      combined,
      params,
      JSON.parse(JSON.stringify(first.snapshot())),
    );
    bars.push(...tape.slice(200).map((e) => second.push(e)));
    expect(bars.flatMap((s) => (s.closed ? [s.closed] : []))).toEqual(
      run(combined, tape, params).bars,
    );
  });
});
