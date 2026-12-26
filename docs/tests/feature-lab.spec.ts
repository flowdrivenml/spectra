import { expect, test } from "@playwright/test";
import { stream } from "../data/market";
import {
  allowedNormalizations,
  buildGraph,
  customHistory,
  evaluate,
  histories,
  history,
  impactBars,
  impactFits,
  invalidation,
  rss,
  type Config,
} from "../lib/features/lab";
import type { MarketEvent } from "../lib/sampling/types";

const config: Config = {
  a: {
    measure: "signed",
    temporal: "eventEwma",
    length: 1,
    normalization: "share",
    window: 3,
  },
  b: {
    measure: "signed",
    temporal: "cumsum",
    length: 1,
    normalization: "none",
    window: 3,
  },
  rule: "none",
  threshold: 0,
};
const trade = (t: number, qty: number, side: 1 | -1): MarketEvent => ({
  kind: "trade",
  t,
  price: 100,
  qty,
  side,
});

test("identical work has one node", () => {
  const graph = buildGraph(config);
  const signed = graph.nodes.filter((n) => n.op === "signed");
  expect(signed).toHaveLength(1);
  expect(graph.usedBy[signed[0].key]).toBe("shared");
});

test("a parameter change rebuilds only that node and its descendants", () => {
  const before = buildGraph({ ...config, rule: "tick", threshold: 2 });
  const after = buildGraph({
    ...config,
    rule: "tick",
    threshold: 2,
    a: { ...config.a, length: 2 },
  });
  const rebuilt = invalidation(before, after).recomputed.map(
    (key) => after.nodes.find((n) => n.key === key)!.op,
  );
  expect(rebuilt.sort()).toEqual(
    ["eventEwma", "eventEwma", "sample", "share"].sort(),
  );
  const boundary = invalidation(
    before,
    buildGraph({ ...config, rule: "tick", threshold: 3 }),
  ).recomputed.map((key) => key.split("{")[0]);
  expect(boundary.sort()).toEqual(["boundary", "sample", "sample"]);
});

test("composition reproduces the hand-checked values", () => {
  const graph = buildGraph(config);
  const rows = evaluate(graph, [
    trade(0, 3, 1),
    trade(1, 1, -1),
    trade(2, 2, 1),
  ]);
  expect(rows.map((r) => r.value[graph.a])).toEqual([1, 0.5, 0.75]);
  expect(rows.map((r) => r.value[graph.b])).toEqual([3, 2, 4]);
});

test("simultaneous events both count, and a gap clears state", () => {
  const graph = buildGraph({
    ...config,
    a: { ...config.a, temporal: "timeEwma", normalization: "none" },
  });
  const rows = evaluate(graph, [
    trade(5, 2, 1),
    trade(5, 4, 1),
    { kind: "gap", t: 6 },
    trade(7, 1, -1),
  ]);
  expect(rows.map((r) => r.value[graph.a])).toEqual([2, 3, null, -1]);
});

test("unsigned volume offers no signed ratio", () => {
  expect(allowedNormalizations("volume")).not.toContain("share");
});

test("a time sample excludes the later event that reveals the close", () => {
  const graph = buildGraph({ ...config, rule: "time", threshold: 100 });
  const rows = evaluate(graph, [trade(10, 3, 1), trade(150, 7, 1)]);
  expect(rows.map((r) => r.value[graph.b])).toEqual([null, 3]);
});

test("outputs are prefix invariant and the ratio is bounded", () => {
  const events = stream("mixed", 80);
  for (const rule of ["tick", "volume", "dollar", "time"] as const) {
    const graph = buildGraph({
      ...config,
      rule,
      threshold: { tick: 5, volume: 40, dollar: 40_000, time: 2000 }[rule],
    });
    const full = evaluate(graph, events);
    const half = evaluate(graph, events.slice(0, 100));
    expect(half.map((r) => r.value)).toEqual(
      full.slice(0, 100).map((r) => r.value),
    );
    for (const r of full) {
      const v = r.value[graph.a];
      if (v !== null) expect(Math.abs(v)).toBeLessThanOrEqual(1 + 1e-12);
    }
  }
});

test("impact fits are causal, and origin never fits better in sample", () => {
  const events = stream("mixed");
  for (const driver of ["signed", "sqrtNotional", "count", "ofi"] as const) {
    const points = impactBars(events, 5, driver);
    const fits = impactFits(points, 10, 8);
    expect(impactFits(points.slice(0, 20), 10, 8)).toEqual(fits.slice(0, 20));
    const last = fits.at(-1)!;
    expect(
      rss(points, last.intercept!.a, last.intercept!.b),
    ).toBeLessThanOrEqual(rss(points, 0, last.origin!) + 1e-9);
  }
  const exact = impactFits(
    [1, 2, 3].map((x) => ({ x, y: 1 + 2 * x, seq: x })),
    3,
    8,
  );
  expect(exact[2].intercept!.a).toBeCloseTo(1);
  expect(exact[2].rolling).toBeCloseTo(2);
  expect(exact[2].origin).toBeCloseTo(34 / 14);
});

test("equal final books, different histories", () => {
  const [a, b, c] = Object.values(histories).map((h) => history(h.changes, 1));
  expect([a.final, b.final, c.final]).toEqual([10, 10, 10]);
  expect([a.additions, a.reductions, a.executed]).toEqual([0, 0, 0]);
  expect([b.additions, b.reductions, b.executed]).toEqual([26, 20, 6]);
  expect([c.additions, c.reductions, c.executed, c.episodes]).toEqual([
    10, 0, 10, 2,
  ]);
  expect(c.occupied).toBeCloseTo(0.4);
  const coarse = history(histories.busy.changes, 200);
  expect([coarse.additions, coarse.reductions, coarse.executed]).toEqual([
    6, 0, 6,
  ]);
  for (const interval of [1, 7, 200]) {
    const r = history(customHistory([10, 25, 0, 5, 40]), interval);
    expect(10 + r.additions - r.reductions - r.executed).toBe(r.final);
  }
});
