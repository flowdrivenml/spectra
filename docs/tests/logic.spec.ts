import { contributions, gapExample } from "../lib/gap";
import { expect, test } from "@playwright/test";
import { tape } from "../data/synthetic";
import { ofi, volumeBuckets } from "../lib/flow";
import { cumulativeOfi } from "../lib/replay";
import { stream } from "../data/market";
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

test("feed gap boundary removes the cross-gap contribution", () => {
  const total = (aware: boolean) =>
    contributions(gapExample, aware).reduce((a, b) => a + b, 0);
  const naive = contributions(gapExample, false);
  expect(total(false) - total(true)).toBe(naive[3]);
  expect(contributions(gapExample, true)[3]).toBe(0);
});

test("replay order flow does not cross a feed gap", () => {
  const events = stream("gap");
  const flow = cumulativeOfi(events);
  const gap = events.findIndex((e) => e.kind === "gap");
  const next = events.findIndex((e, i) => i > gap && e.kind === "book");
  expect(flow[next]).toBe(flow[gap]);
});
