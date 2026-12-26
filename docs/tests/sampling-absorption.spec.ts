// Absorption bars and generalized clocks: boundary, alignment and state rules.
import { expect, test } from "@playwright/test";
import { operator } from "../lib/sampling/registry";
import { createRunner, defaults, run } from "../lib/sampling/runner";
import type { Level, MarketEvent, Params } from "../lib/sampling/types";

const imbalance = operator("absorption-imbalance");
const absorptionRun = operator("absorption-run");

const quote = (
  t: number,
  bp = 99,
  bq = 20,
  ap = 101,
  aq = 20,
): MarketEvent => ({
  kind: "book",
  t,
  bids: [[bp, bq]],
  asks: [[ap, aq]],
});
const trade = (
  t: number,
  side: 1 | -1 | 0,
  qty: number,
  price = side === -1 ? 99 : 101,
): MarketEvent => ({ kind: "trade", t, side, qty, price });

const final = (id: string, events: MarketEvent[], params: Params) => {
  const runner = createRunner(operator(id), params);
  const steps = events.map((e) => runner.push(e));
  return { steps, state: runner.snapshot().state as any };
};

/** One aggressive buy of 10 meeting different responses. */
const response = (after: MarketEvent, gateSign = 1) =>
  final("absorption-imbalance", [quote(0), trade(1, 1, 10), after], {
    ...imbalance.example.params,
    beta: 2,
    gateSign,
    floor: 1000,
    muInit: 0,
  }).steps[2].detail!.a as number;

test("the same buy scores differently under different responses", () => {
  const cases: [MarketEvent, number, number][] = [
    [quote(2), -5, -5], // quote held, size restored
    [quote(2, 99, 20, 101, 10), -2.4308, -1.248], // ask depleted
    [quote(2, 100, 20, 102, 20), -0.6767, -0.6767], // mid up one tick
    [quote(2, 98, 20, 100, 20), -0.6767, -0.6767], // mid down one tick
    [quote(2, 99, 20, 101, 60), -2.6894, -7.3106], // more size at the ask
  ];
  for (const [after, drafted, variant] of cases) {
    expect(response(after)).toBeCloseTo(drafted, 4);
    expect(response(after, -1)).toBeCloseTo(variant, 4);
  }
});

test("a sell scores positive and depletion is read on the bid side", () => {
  const { steps } = final(
    "absorption-imbalance",
    [quote(0), trade(1, -1, 10), quote(2, 99, 10, 101, 500)],
    { ...imbalance.example.params, floor: 1000 },
  );
  expect(steps[2].detail!.a as number).toBeCloseTo(5 * Math.exp(-1), 6);
});

test("a trade is scored only when a later book is observed", () => {
  const pending = final(
    "absorption-imbalance",
    [quote(0), trade(1, 1, 500), { kind: "timer", t: 2 }],
    { ...imbalance.example.params, muInit: 3 },
  );
  expect(pending.steps.every((s) => !s.closed && s.value === 0)).toBe(true);
  // A large crossing impulse overshoots; the book that reveals it closes.
  const { bars } = run(imbalance, [quote(0), trade(1, 1, 500), quote(1)], {
    ...imbalance.example.params,
    muInit: 3,
  });
  expect(bars[0].triggerSeq).toBe(2);
  expect(bars[0].overshoot).toBeCloseTo(250 - 12, 6);
});

test("threshold equality closes", () => {
  const events = [quote(0), trade(1, 1, 10), quote(1)];
  const open = { ...imbalance.example.params, floor: 1000 };
  const theta = Math.abs(final(imbalance.id, events, open).steps[2].value!);
  const { bars } = run(imbalance, events, {
    ...imbalance.example.params,
    tInit: 1,
    muInit: theta,
  });
  expect(bars).toHaveLength(1);
  expect(bars[0].overshoot).toBe(0);
});

test("unknown direction and warm-up contribute nothing", () => {
  const events = [quote(0), trade(1, 0, 500), quote(2), trade(3, 1, 10)];
  const unknown = final(
    imbalance.id,
    [...events.slice(0, 3)],
    imbalance.example.params,
  );
  expect(unknown.state.seen).toBe(0);
  const warm = final(
    imbalance.id,
    [quote(0), trade(1, 1, 500), quote(2), trade(3, 1, 10), quote(4)],
    { ...imbalance.example.params, warmup: 1, muInit: 3 },
  );
  expect(warm.steps[2].value).toBeNull();
  expect(warm.steps[4].value).toBeLessThan(0);
  expect(warm.state.count).toBe(1);
});

test("an empty book side leaves waiting trades unscored", () => {
  const empty: MarketEvent = { kind: "book", t: 2, bids: [], asks: [] };
  const { state } = final(
    imbalance.id,
    [quote(0), trade(1, 1, 10), empty, quote(3)],
    imbalance.example.params,
  );
  expect(state.seen).toBe(0);
});

test("a boundary keeps flow state; a gap clears it", () => {
  for (const op of [imbalance, absorptionRun]) {
    const { events, params } = op.example;
    const { state, steps } = final(op.id, events, params);
    expect(steps.at(-1)!.closed).toBeTruthy();
    expect(state.count).toBe(0);
    expect(state.vBuy).toBeGreaterThan(0);
    expect(state.sigma).toBeGreaterThan(0);
    const after = final(op.id, [...events, { kind: "gap", t: 20 }], params);
    expect(after.state).toMatchObject({
      vBuy: 0,
      vSell: 0,
      sigma: 0,
      seen: 0,
      book: null,
      expectedT: state.expectedT,
    });
  }
});

test("zero impulses lower the positive share only", () => {
  // Equal buy and sell memory gives Dom = 0, so a = 0.
  const flow = [quote(0), trade(1, 1, 10), quote(2), trade(3, -1, 5), quote(4)];
  const { state, steps } = final("absorption-run", flow, {
    ...absorptionRun.example.params,
    floor: 1000,
  });
  expect(Math.abs(steps[4].detail!.a as number)).toBe(0);
  expect(state.pi).toBeCloseTo(0.125, 12);
  expect(state.meanNegative).toBeCloseTo(4, 6);
});

test("event count ignores timers and venue B and accepts equal times", () => {
  const events: MarketEvent[] = [
    trade(5, 1, 1),
    { kind: "timer", t: 5 },
    { ...trade(5, 1, 1), venue: "B" } as MarketEvent,
    trade(5, 1, 1),
  ];
  const { bars } = run(operator("event-count"), events, { theta: 2 });
  expect(bars.map((b) => b.triggerSeq)).toEqual([3]);
});

test("OFI and variation keep the previous quote at a boundary only", () => {
  for (const [id, key] of [
    ["ofi-bars", "quote"],
    ["price-variation", "mid"],
  ]) {
    const { events, params } = operator(id).example;
    const { state } = final(id, events, params);
    expect(state[key]).not.toBeNull();
    const gap = final(
      id,
      [...events, { kind: "gap", t: 20 }, quote(21, 200, 50, 201, 1)],
      params,
    );
    expect(gap.steps.at(-1)!.value).toBe(0);
  }
});

test("squared variation and a single large move", () => {
  const events = [quote(0), quote(1, 109, 20, 111, 20)];
  const { bars } = run(operator("price-variation"), events, {
    theta: 3,
    power: 2,
  });
  expect(bars[0].statistic).toBe(100);
  expect(bars[0].overshoot).toBe(97);
});

test("turnover needs a known side and displayed depth", () => {
  const op = operator("liquidity-turnover");
  const params = { theta: 1, levels: 1 };
  const events = [
    trade(0, 1, 100),
    quote(1, 99, 20, 101, 0),
    trade(2, 1, 100),
    trade(3, 0, 100),
  ];
  expect(run(op, events, params).bars).toHaveLength(0);
});

test("surprisal predicts from earlier trades only and keeps its model", () => {
  const op = operator("surprisal");
  const { events, params } = op.example;
  const { steps, state } = final(op.id, events, params);
  expect(steps[0].detail!.probability).toBe(0.5);
  expect(steps[4].detail!.probability).toBeCloseTo(1 / 6, 12);
  expect(state).toMatchObject({ buys: 5, sells: 3, sum: 0 });
  const gap = final(op.id, [...events, { kind: "gap", t: 9 }], params);
  expect(gap.state).toMatchObject({ buys: 5, sells: 3 });
  const warm = run(op, events, { ...params, warmup: 8 });
  expect(warm.steps.every((s) => s.value === null)).toBe(true);
  const unknown = final(op.id, [trade(0, 0, 9, 100)], params);
  expect(unknown.state.seen).toBe(0);
});

test("unfinished bars are not emitted and bad parameters are refused", () => {
  for (const op of [imbalance, absorptionRun]) {
    const short = run(op, op.example.events.slice(0, 3), op.example.params);
    expect(short.bars).toHaveLength(0);
    expect(short.open).not.toBeNull();
    expect(() => createRunner(op, { ...defaults(op), hV: 0 })).toThrow();
  }
});
