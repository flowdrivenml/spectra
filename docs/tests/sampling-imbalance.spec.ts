import { expect, test } from "@playwright/test";
import type { MarketEvent } from "../lib/sampling/types";
import { imbalance } from "../lib/sampling/operators/imbalance";
import { runs } from "../lib/sampling/operators/run";
import { createRunner, defaults, run } from "../lib/sampling/runner";

const all = [...imbalance, ...runs];
const op = (id: string) => all.find((o) => o.id === id)!;

const trade = (
  price: number,
  qty = 1,
  side: 1 | -1 | 0 = 1,
  t = 0,
): MarketEvent => ({ kind: "trade", t, price, qty, side });

/** Aggressor signs and a fixed threshold, so each rule is isolated. */
const fixed = (id: string, threshold: number, extra = {}) => ({
  ...defaults(op(id)),
  signSource: 1,
  minTrades: 1,
  fixed: threshold,
  ...extra,
});

const closes = (id: string, events: MarketEvent[], params: object) =>
  run(op(id), events, { ...params } as never).bars.map((b) => b.triggerSeq);

test("registers the six constructions", () => {
  expect(all.map((o) => o.id)).toEqual([
    "tick-imbalance",
    "volume-imbalance",
    "dollar-imbalance",
    "tick-run",
    "volume-run",
    "dollar-run",
  ]);
});

test("equality closes, one unit short does not", () => {
  for (const [id, exact] of [
    ["tick-imbalance", 2],
    ["volume-imbalance", 6],
    ["dollar-imbalance", 600],
    ["tick-run", 2],
    ["volume-run", 6],
    ["dollar-run", 600],
  ] as const) {
    const events = [trade(100, 3), trade(100, 3)];
    expect(closes(id, events, fixed(id, exact)), id).toEqual([1]);
    expect(closes(id, events, fixed(id, exact + 1)), id).toEqual([]);
  }
});

test("a large crossing trade stays whole and reports its overshoot", () => {
  for (const id of ["volume-imbalance", "volume-run"]) {
    const [bar] = run(
      op(id),
      [trade(100, 500, -1), trade(100, 1, -1)],
      fixed(id, 10),
    ).bars;
    expect(bar.volume).toBe(500);
    expect(bar.overshoot).toBe(490);
    expect(bar.lastSeq).toBe(0);
  }
});

test("opposite flow cancels for imbalance but not for runs", () => {
  const events = [1, -1, 1, -1, 1].map((s) => trade(100, 1, s as 1 | -1));
  expect(closes("tick-imbalance", events, fixed("tick-imbalance", 3))).toEqual(
    [],
  );
  expect(closes("tick-run", events, fixed("tick-run", 3))).toEqual([4]);
});

test("equal timestamps follow array order", () => {
  const events = [1, 2, 3, 4].map(() => trade(100, 1, 1, 7));
  expect(closes("tick-run", events, fixed("tick-run", 2))).toEqual([1, 3]);
});

test("unknown direction stays in the bar but does not count", () => {
  for (const id of ["tick-imbalance", "tick-run"]) {
    const [bar] = run(
      op(id),
      [trade(100, 5, 0), trade(100), trade(100, 9, 0), trade(100)],
      fixed(id, 2),
    ).bars;
    expect([bar.trades, bar.volume, bar.statistic]).toEqual([4, 16, 2]);
  }
});

test("tick rule: unsigned until a change, then repeats the sign", () => {
  const events = [100, 100, 101, 101].map((p) => trade(p, 1, -1));
  const { steps, bars } = run(
    op("tick-imbalance"),
    events,
    fixed("tick-imbalance", 2, { signSource: 0 }),
  );
  expect(steps.map((s) => s.value)).toEqual([null, null, 1, 2]);
  expect(bars[0].firstSeq).toBe(0);
});

test("minimum trades and minimum volume delay closure", () => {
  const events = [1, 2, 3].map(() => trade(100, 2));
  for (const id of ["volume-imbalance", "volume-run"]) {
    expect(closes(id, events, fixed(id, 1, { minTrades: 3 }))).toEqual([2]);
    expect(closes(id, events, fixed(id, 1, { minVolume: 4 }))).toEqual([1]);
  }
});

test("zero expectation needs a non-zero imbalance, without a unit floor", () => {
  const p = {
    ...defaults(op("volume-imbalance")),
    signSource: 1,
    initialMean: 0,
    minTrades: 1,
  };
  expect(closes("volume-imbalance", [trade(100, 1, 0)], p)).toEqual([]);
  expect(closes("volume-imbalance", [trade(100, 1, -1)], p)).toEqual([0]);
});

for (const o of all) {
  test(`${o.id}: the threshold is frozen while a bar is open`, () => {
    const { steps } = run(o, o.example.events, o.example.params);
    for (let i = 1; i < steps.length; i++)
      if (!steps[i - 1].closed)
        expect(steps[i].threshold).toBe(steps[i - 1].threshold);
  });

  test(`${o.id}: closure resets the bar and keeps the estimates`, () => {
    const runner = createRunner(o, o.example.params);
    let signed = 0;
    for (const e of o.example.events) {
      const step = runner.push(e);
      signed = (step.detail?.T as number) ?? signed;
      if (step.closed) break;
    }
    const s = runner.snapshot().state as Record<string, number>;
    expect([s.trades, s.volume]).toEqual([0, 0]);
    // h_T = 1 in every example, so the update is a plain average.
    expect(s.expectedTrades).toBe(
      (o.example.params.initialTrades + signed) / 2,
    );
    expect(s.threshold).toBeGreaterThan(0);
  });

  test(`${o.id}: a gap discards the bar, clears the tick rule only`, () => {
    const runner = createRunner(o, o.example.params);
    const events = o.example.events;
    let i = 0;
    while (!runner.push(events[i++]).closed);
    // One minimal trade opens the next bar without closing it.
    runner.push(trade(101, 0.001, 1));
    const before = runner.snapshot().state as Record<string, number>;
    runner.push({ kind: "gap", t: events[i].t });
    const after = runner.snapshot().state as Record<string, number>;
    expect(runner.open()).toBeNull();
    expect(runner.discarded()).toBe(1);
    expect([after.previous, after.sign, after.trades]).toEqual([null, 0, 0]);
    for (const key of ["expectedTrades", "mean", "buyShare", "buySize"])
      expect(after[key]).toBe(before[key]);
  });

  test(`${o.id}: the unfinished bar is not emitted`, () => {
    const events = o.example.events.slice(0, o.example.closes[0]);
    const result = run(o, events, o.example.params);
    expect(result.bars).toEqual([]);
    expect(result.open).not.toBeNull();
  });

  test(`${o.id}: books and timers belong to no bar`, () => {
    const noise: MarketEvent[] = [
      { kind: "book", t: 0, bids: [[99, 1]], asks: [[101, 1]] },
      { kind: "timer", t: 0 },
    ];
    const mixed = o.example.events.flatMap((e) => [...noise, e]);
    const strip = (events: MarketEvent[]) =>
      run(o, events, o.example.params).bars.map((b) => [
        b.volume,
        b.events,
        b.statistic,
        b.threshold,
      ]);
    expect(strip(mixed)).toEqual(strip(o.example.events));
  });
}
