import { components, sourceUrl, targets } from "../data/components";
import { scenarios, stages as prep } from "../data/scenarios";
import { contributions, gapExample } from "../lib/gap";
import { expect, test } from "@playwright/test";
import { tape } from "../data/synthetic";
import { eligible, nativeRuleAllows } from "../lib/governance";
import { ofi, volumeBuckets } from "../lib/flow";
import { replay, session } from "../lib/replay";
import { fixedClock, imbalanceClock } from "../lib/sampling";
import { simulate } from "../lib/schedule";
import { stages } from "../lib/sweep";

test("sweep counts follow the stated dependencies", () => {
  const { total, rows } = stages({
    halfLives: 20,
    thresholds: 10,
    horizons: 10,
    liquidity: 5,
  });
  expect(total).toBe(10_000);
  expect(rows.map((r) => r.distinct)).toEqual([1, 20, 200, 5, 10, 10_000]);
});

test("VPIN worked example", () => {
  const { full, open } = volumeBuckets(
    [
      { qty: 6, side: 1 },
      { qty: 7, side: -1 },
      { qty: 2, side: 1 },
      { qty: 9, side: 1 },
    ],
    10,
  );
  expect(full).toEqual([
    { buy: 6, sell: 4 },
    { buy: 7, sell: 3 },
  ]);
  expect(open).toEqual({ buy: 4, sell: 0 });
});

test("OFI contributions", () => {
  const q = (bid: number, bidSize: number, ask: number, askSize: number) => ({
    bid,
    bidSize,
    ask,
    askSize,
  });
  expect(ofi(q(100, 5, 101, 4), q(100, 8, 101, 4))).toBe(3);
  expect(ofi(q(100, 8, 101, 4), q(100, 8, 101, 2))).toBe(2);
  expect(ofi(q(100, 8, 101, 2), q(101, 3, 102, 6))).toBe(5);
});

test("tick imbalance worked example closes on the seventh sign", () => {
  const prices = [10, 11, 12, 11, 12, 13, 14, 15];
  const steps = imbalanceClock(
    prices.map((price, t) => ({ t, price, qty: 1, side: 1 })),
    {
      halfLifeBars: 5,
      halfLifeTicks: 60,
      initialTicks: 20,
      initialMean: 0.25,
      minTicks: 1,
    },
  );
  expect(steps.findIndex((s) => s.closes)).toBe(7);
});

test("fixed clocks do not change closed bars when data is appended", () => {
  const trades = tape(200);
  const all = fixedClock(trades, "volume", 100);
  const prefix = fixedClock(trades.slice(0, 90), "volume", 100);
  expect(all.slice(0, 90)).toEqual(prefix);
});

test("replay is deterministic and the book never crosses", () => {
  const events = session(400);
  for (let i = 12; i <= events.length; i++) {
    const state = replay(events, i);
    // A consumed level is removed before its replacement, never crossed.
    expect(state.quote!.ask).toBeGreaterThan(state.quote!.bid);
  }
  expect(replay(events, 200)).toEqual(replay(events, 200));
});

test("every scheduler runs each task over each batch in order", () => {
  const tasks = [
    { name: "a", cost: 1 },
    { name: "b", cost: 5 },
    { name: "c", cost: 2 },
  ];
  for (const strategy of ["sequential", "static", "dynamic"] as const) {
    const result = simulate(tasks, 6, 2, 2, strategy);
    expect(result.spans).toHaveLength(18);
    expect(result.peak).toBeLessThanOrEqual(2);
    for (let task = 0; task < 3; task++)
      expect(
        result.spans.filter((s) => s.task === task).map((s) => s.batch),
      ).toEqual([0, 1, 2, 3, 4, 5]);
  }
});

test("approval matrix, and where one native approval falls short", () => {
  expect(eligible("pavlo", ["Faiyaz"])).toBe(true);
  expect(eligible("faiyaz", ["Pavlo"])).toBe(true);
  expect(nativeRuleAllows("pavlo", [])).toBe(false);
  for (const author of ["external", "agent", "bot"] as const) {
    expect(eligible(author, ["Pavlo"])).toBe(false);
    expect(nativeRuleAllows(author, ["Pavlo"])).toBe(true);
    expect(eligible(author, ["Pavlo", "Faiyaz"])).toBe(true);
  }
});

test("feed gap boundary removes the cross-gap contribution", () => {
  const total = (aware: boolean) =>
    contributions(gapExample, aware).reduce((a, b) => a + b, 0);
  const naive = contributions(gapExample, false);
  expect(total(false) - total(true)).toBe(naive[3]);
  expect(contributions(gapExample, true)[3]).toBe(0);
});

test("component inventory and scenarios are consistent", () => {
  expect(new Set(components.map((c) => c.name)).size).toBe(components.length);
  for (const c of components) {
    expect(Boolean(c.target), c.name).toBe(
      c.classification !== "Remain external",
    );
    if (c.target) expect(targets[c.target]).toBeTruthy();
    if (c.origin === "draft") expect(c.files).toEqual([]);
    else expect(sourceUrl(c.origin, c.files[0])).toContain("github.com");
  }
  const ids = prep.map((s) => s.id);
  for (const s of scenarios)
    expect(s.run).toEqual(ids.filter((id) => s.run.includes(id)));
});
