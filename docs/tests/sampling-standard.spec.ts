import { expect, test } from "@playwright/test";
import { stream } from "../data/market";
import { operator } from "../lib/sampling/registry";
import { createRunner, defaults, run } from "../lib/sampling/runner";
import type { MarketEvent } from "../lib/sampling/types";

const trade = (
  t: number,
  price: number,
  qty = 1,
  side: 1 | -1 | 0 = 1,
): MarketEvent => ({ kind: "trade", t, price, qty, side });
const timer = (t: number): MarketEvent => ({ kind: "timer", t });
const gap = (t: number): MarketEvent => ({ kind: "gap", t });
const book = (t: number): MarketEvent => ({
  kind: "book",
  t,
  bids: [[99, 1]],
  asks: [[101, 1]],
});
const tape = (...prices: number[]) => prices.map((p, i) => trade(i, p));
const go = (
  id: string,
  events: MarketEvent[],
  params: Record<string, number>,
) => run(operator(id), events, params);
const spans = (bars: { firstSeq: number; lastSeq: number }[]) =>
  bars.map((b) => [b.firstSeq, b.lastSeq]);

const ids = [
  "time",
  "tick",
  "volume",
  "dollar",
  "range",
  "directional-change",
  "cusum",
];

test("books, timers and venue B are never members of these bars", () => {
  for (const id of ids) {
    const op = operator(id);
    const events = stream("divergence");
    for (const bar of run(op, events, defaults(op)).bars)
      expect(bar.events, id).toBe(bar.trades);
  }
});

test.describe("time bars", () => {
  const h = { interval: 1000, origin: 0 };

  test("boundary event belongs to the ending interval", () => {
    const { bars } = go(
      "time",
      [trade(1000, 100), trade(1000, 101), trade(1001, 102), timer(2001)],
      h,
    );
    expect(spans(bars)).toEqual([
      [0, 1],
      [2, 2],
    ]);
  });

  test("availability follows nominal close; the trigger is not a member", () => {
    const { bars } = go("time", [trade(100, 100), trade(7300, 105, 4)], h);
    expect(bars).toHaveLength(1);
    expect(bars[0]).toMatchObject({
      closeTime: 100,
      availableTime: 7300,
      triggerSeq: 1,
      high: 100,
      volume: 1,
      overshoot: null,
    });
  });

  test("a timer at the boundary does not close; a later one does", () => {
    expect(go("time", [trade(100, 100), timer(1000)], h).bars).toEqual([]);
    expect(go("time", [trade(100, 100), timer(1001)], h).bars).toHaveLength(1);
  });

  test("empty intervals and a book event", () => {
    const { bars, open } = go(
      "time",
      [trade(100, 100), book(1500), timer(2500), timer(9500), book(9600)],
      h,
    );
    expect(bars).toHaveLength(1);
    expect(bars[0].availableTime).toBe(1500);
    expect(open).toBeNull();
  });

  test("origin moves the boundaries", () => {
    const events = [trade(900, 100), trade(1100, 100), timer(5000)];
    expect(go("time", events, h).bars).toHaveLength(2);
    expect(
      go("time", events, { interval: 1000, origin: 500 }).bars,
    ).toHaveLength(1);
  });

  test("a gap discards the open bar even past its nominal close", () => {
    const result = go("time", [trade(100, 100), gap(5000), timer(6000)], h);
    expect(result.bars).toEqual([]);
    expect(result.discarded).toBe(1);
  });
});

test.describe("tick, volume and dollar bars", () => {
  test("unknown side and zero quantity count as trades", () => {
    const [bar] = go("tick", [trade(0, 100, 0, 0), trade(0, 100, 2, 0)], {
      trades: 2,
    }).bars;
    expect(bar).toMatchObject({
      trades: 2,
      volume: 2,
      buyVolume: 0,
      sellVolume: 0,
      overshoot: 0,
    });
  });

  test("equality closes and overshoot is not carried", () => {
    const { bars, open } = go(
      "volume",
      [trade(0, 100, 10), trade(0, 100, 35), trade(0, 100, 9)],
      { volume: 10 },
    );
    expect(bars.map((b) => [b.statistic, b.overshoot])).toEqual([
      [10, 0],
      [35, 25],
    ]);
    expect(open?.volume).toBe(9);
  });

  test("a trade many times the threshold closes exactly one bar", () => {
    const { bars } = go("dollar", [trade(0, 1000, 400)], { notional: 100 });
    expect(bars).toHaveLength(1);
    expect(bars[0]).toMatchObject({
      notional: 400_000,
      overshoot: 399_900,
    });
  });

  test("notional is exact integer arithmetic", () => {
    const events = Array.from({ length: 1000 }, (_, i) => trade(i, 99_999, 7));
    const [bar] = go("dollar", events, { notional: 699_993_000 }).bars;
    expect(bar.statistic).toBe(699_993_000);
    expect(bar.overshoot).toBe(0);
  });

  test("a gap clears the accumulator", () => {
    const { bars, discarded } = go(
      "volume",
      [trade(0, 100, 9), gap(1), trade(2, 100, 9), trade(3, 100, 1)],
      { volume: 10 },
    );
    expect(spans(bars)).toEqual([[2, 3]]);
    expect(discarded).toBe(1);
  });
});

test.describe("range bars", () => {
  test("range is bar-local: a jump between bars is not counted", () => {
    const { bars, open } = go("range", tape(100, 103, 200, 201), { range: 3 });
    expect(spans(bars)).toEqual([[0, 1]]);
    expect(open).toMatchObject({ high: 201, low: 200 });
  });

  test("oscillation inside the range never closes", () => {
    expect(
      go("range", tape(100, 102, 100, 102, 100), { range: 3 }).bars,
    ).toEqual([]);
  });
});

test.describe("directional-change bars", () => {
  const p = { reversal: 3 };

  test("the extremum precedes its confirmation", () => {
    const { steps, bars } = go(
      "directional-change",
      tape(100, 103, 106, 106, 105, 103),
      p,
    );
    expect(bars.map((b) => b.triggerSeq)).toEqual([1, 5]);
    // A repeated extreme keeps the first time it was reached.
    expect(steps[5].detail).toMatchObject({
      "extremum event": 2,
      "extremum time": 2,
      "confirmed at": 5,
    });
    expect(steps[2].detail).not.toHaveProperty("extremum event");
  });

  test("continuation never closes", () => {
    expect(
      go("directional-change", tape(100, 103, 110, 120, 130), p).bars,
    ).toHaveLength(1);
  });

  test("trend survives a bar close but not a gap", () => {
    const events = [...tape(100, 103), gap(2), trade(3, 90), trade(4, 89)];
    const { steps, bars } = go("directional-change", events, p);
    expect(bars).toHaveLength(1);
    expect(steps[4].detail?.trend).toBe("unknown");
    expect(steps[4].value).toBe(1);
  });
});

test.describe("CUSUM event bars", () => {
  const p = { threshold: 3 };

  test("both sums are zero after every event", () => {
    const op = operator("cusum");
    for (const id of ["mixed", "trend", "block"] as const) {
      const runner = createRunner(op, defaults(op));
      for (const event of stream(id))
        if (runner.push(event).closed)
          expect(runner.snapshot().state).toMatchObject({ up: 0, down: 0 });
    }
  });

  test("equals a range rule anchored at the previous close", () => {
    const h = 5;
    for (const id of ["mixed", "trend", "gap"] as const) {
      const events = stream(id);
      const expected: number[] = [];
      let seen: number[] = [];
      events.forEach((e, i) => {
        if (e.kind === "gap") seen = [];
        if (e.kind !== "trade") return;
        seen.push(e.price);
        if (Math.max(...seen) - Math.min(...seen) < h) return;
        expected.push(i);
        seen = [e.price];
      });
      const { bars } = go("cusum", events, { threshold: h });
      expect(bars.map((b) => b.triggerSeq)).toEqual(expected);
    }
  });

  test("a sum equals the move from its running extreme", () => {
    const prices = [100, 102, 101, 99, 104, 103, 106, 101];
    const { steps } = go("cusum", tape(...prices), { threshold: 1000 });
    for (let i = 1; i < prices.length; i++) {
      const seen = prices.slice(0, i + 1);
      const d = steps[i].detail!;
      expect(d["S+"]).toBe(prices[i] - Math.min(...seen));
      expect(d["S-"]).toBe(prices[i] - Math.max(...seen));
    }
  });

  test("the first trade after a gap contributes no change", () => {
    const { bars } = go(
      "cusum",
      [...tape(100, 102), gap(2), trade(3, 200), trade(4, 201)],
      p,
    );
    expect(bars).toEqual([]);
  });
});

test("the price rules separate on the same tapes", () => {
  const closes = (prices: number[]) =>
    ["range", "directional-change", "cusum"].map((id) =>
      go(id, tape(...prices), defaultsFor(id)).bars.map((b) => b.triggerSeq),
    );
  const defaultsFor = (id: string): Record<string, number> =>
    id === "range"
      ? { range: 3 }
      : id === "cusum"
        ? { threshold: 3 }
        : { reversal: 3 };
  // Oscillation: 8 ticks of absolute movement, no rule closes.
  expect(closes([100, 102, 100, 102, 100])).toEqual([[], [], []]);
  // Steady rise: directional change signals once, the others twice.
  expect(closes([100, 101, 102, 103, 104, 105, 106, 107])).toEqual([
    [3, 7],
    [3],
    [3, 6],
  ]);
});

test("streams are used with defaults", () => {
  for (const id of ids) {
    const op = operator(id);
    expect(run(op, stream("mixed"), defaults(op)).bars.length).toBeGreaterThan(
      1,
    );
  }
});
