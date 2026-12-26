import { expect, test } from "@playwright/test";
import { disagreement, flowExample } from "../lib/features/multistream";
import {
  divergenceBps,
  externalClock,
  externalExample,
  overlap,
  quote,
  rule,
  rules,
  runExample,
  runRule,
  trade,
  type MvEvent,
} from "../lib/multi-venue";
import { operator, run } from "../lib/sampling";
import {
  baseScenario,
  flowViews,
  generate,
  members,
  sample,
  stateAt,
  weightsFor,
} from "../lib/multi-venue-lab";

for (const r of rules)
  test(`${r.id}: hand-computed closures`, () => {
    expect(runExample(r).bars.map((b) => b.triggerSeq)).toEqual(
      r.example.closes,
    );
  });

for (const r of rules)
  test(`${r.id}: causal, deterministic, and no bar across a gap`, () => {
    const { events, venues, params } = r.example;
    const options = { venues, params };
    const full = runRule(r, events, options);
    expect(runRule(r, events, options)).toEqual(full);
    // Truncating the stream never changes earlier boundaries.
    for (let n = 0; n <= events.length; n++)
      expect(runRule(r, events.slice(0, n), options).bars).toEqual(
        full.bars.filter((b) => b.triggerSeq < n),
      );
    const cut = events.length >> 1;
    const gapped: MvEvent[] = [
      ...events.slice(0, cut),
      { t: events[cut].t, venue: venues[0], kind: "gap" },
      ...events.slice(cut),
    ];
    for (const b of runRule(r, gapped, options).bars)
      expect(b.firstSeq > cut || b.lastSeq < cut).toBe(true);
  });

test("invalid parameters are rejected", () => {
  for (const r of rules)
    for (const p of r.params)
      expect(() =>
        runRule(r, [], { venues: ["A"], params: { [p.key]: p.min - 1 } }),
      ).toThrow(p.key);
});

test("the disagreement example of the specification scores 0.8", () => {
  expect(disagreement(Object.values(flowExample))).toBeCloseTo(0.8, 12);
});

test("external clock: the exact worked example", () => {
  const options = {
    sources: ["Binance", "OKX"],
    target: "Bybit",
    threshold: 1000,
  };
  const { rows, pending } = externalClock(externalExample, options);
  expect(rows).toEqual([
    {
      id: 0,
      boundary: 3,
      availableTime: 400,
      clockNotional: 1000,
      open: 100,
      high: 101,
      low: 100,
      close: 101,
      volume: 3,
      notional: 301,
      trades: 2,
      empty: false,
      filled: false,
      lastPrice: 101,
      lastPriceAgeMs: 100,
    },
    {
      id: 1,
      boundary: 4,
      availableTime: 500,
      clockNotional: 1000,
      open: null,
      high: null,
      low: null,
      close: null,
      volume: 0,
      notional: 0,
      trades: 0,
      empty: true,
      filled: false,
      lastPrice: 101,
      lastPriceAgeMs: 200,
    },
  ]);
  // Event 6 belongs to the unfinished bar, never to a completed one.
  expect(pending).toMatchObject({ clock: 0, open: 102, volume: 1 });

  const carry = externalClock(externalExample, { ...options, fill: "carry" });
  expect(carry.rows[1]).toMatchObject({
    open: 101,
    close: 101,
    volume: 0,
    empty: true,
    filled: true,
  });
  // No target quote in the example, so nothing can be quote-derived.
  const quoted = externalClock(externalExample, { ...options, fill: "quote" });
  expect(quoted.rows[1]).toMatchObject({ close: null, filled: false });
  const withQuote = [...externalExample];
  withQuote.splice(4, 0, quote(450, "Bybit", 101.5));
  expect(
    externalClock(withQuote, { ...options, fill: "quote" }).rows[1],
  ).toMatchObject({ close: 101.5, filled: true });
});

test("external boundaries ignore excluded target events", () => {
  const options = {
    sources: ["Binance", "OKX"],
    target: "Bybit",
    threshold: 1000,
  };
  const without = externalExample.filter((e) => e.venue !== "Bybit");
  const times = (events: MvEvent[]) =>
    externalClock(events, options).rows.map((r) => r.availableTime);
  expect(times(without)).toEqual(times(externalExample));
});

test("two-venue group divergence reproduces the existing operator", () => {
  const existing = operator("cross-venue-divergence");
  const converted: MvEvent[] = existing.example.events.map((e) => {
    if (e.kind === "trade")
      return trade(e.t, e.venue ?? "A", e.price, e.qty, e.side || 1);
    if (e.kind !== "book") throw Error("unexpected " + e.kind);
    return {
      t: e.t,
      venue: e.venue ?? "A",
      kind: "quote",
      bid: e.bids[0][0],
      ask: e.asks[0][0],
      bidQty: e.bids[0][1],
      askQty: e.asks[0][1],
    };
  });
  const { L, H, maxAge } = existing.example.params;
  const extended = runRule(rule("multi-venue-divergence"), converted, {
    venues: ["A", "B"],
    params: { low: L, high: H, reference: 0, minVenues: 2 },
    maxAgeMs: maxAge,
  });
  expect(extended.bars.map((b) => b.triggerSeq)).toEqual(
    run(existing, existing.example.events, existing.example.params).bars.map(
      (b) => b.triggerSeq,
    ),
  );
});

test("maximum duration excludes the revealing event", () => {
  const r = rule("market-participation");
  const events = [
    trade(0, "A", 100, 1, 1),
    trade(100, "A", 100, 1, 1),
    trade(1000, "A", 100, 1, 1),
  ];
  const [bar] = runRule(r, events, {
    venues: ["A", "B", "C"],
    maxDurationMs: 1000,
  }).bars;
  expect([bar.lastSeq, bar.triggerSeq, bar.reason]).toEqual([
    1,
    2,
    "maximum duration",
  ]);
});

test("measures", () => {
  const h = (x: [number, number][]) => new Map(x);
  expect(overlap([h([[1, 5]]), h([[1, 9]])])).toBe(1);
  expect(overlap([h([[1, 5]]), h([[2, 9]])])).toBe(0);
  expect(overlap([h([[1, 5]])])).toBeNull();
  const mids = { A: 1002, B: 1000, C: 1000 };
  expect(divergenceBps(mids, "median", "B")).toBeCloseTo(20, 9);
  expect(divergenceBps({ A: 7, B: 7, C: 7 }, "leave-one-out", "A")).toBe(0);
});

test("laboratory scenario is deterministic and every rule fires on it", () => {
  const events = generate(baseScenario);
  expect(generate(baseScenario)).toEqual(events);
  const counts = Object.fromEntries(
    rules.map((r) => [
      r.id,
      sample(r.id, events, members(baseScenario)).bars.length,
    ]),
  );
  for (const [id, n] of Object.entries(counts))
    expect(n, id).toBeGreaterThan(0);
});

test("consolidation before and after the ratio differ, and both are causal", () => {
  const events = generate(baseScenario);
  const venues = members(baseScenario);
  const at = (stream: MvEvent[]) =>
    flowViews(stateAt(stream, venues, 3000), venues[1], "equal");
  const full = at(events);
  expect(full.pooled).not.toBeCloseTo(full.averaged!, 6);
  expect(at(events.filter((e) => e.t <= 3000))).toEqual(full);
});

test("missing and stale venues are excluded and weights renormalized", () => {
  const s = { ...baseScenario, missing: "OKX", stale: "Bybit" };
  const states = stateAt(generate(s), members(s), 5000);
  expect(states.map((x) => x.status)).toEqual(["ok", "stale", "missing"]);
  expect([...weightsFor(states, "equal").values()]).toEqual([1]);
});
