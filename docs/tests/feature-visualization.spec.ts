import { expect, test } from "@playwright/test";
import {
  defaultParams,
  generate,
  LOW,
  market,
  replay,
  scenarios,
  STEPS,
  type ScenarioId,
} from "../lib/visualization";
import * as m from "../lib/visualization-measures";

const ids = Object.keys(scenarios) as ScenarioId[];
const run = (id: ScenarioId) => market(defaultParams(id));

test("streams are deterministic and replay is causal", () => {
  for (const id of ids) {
    const events = generate(defaultParams(id));
    expect(events).toEqual(generate(defaultParams(id)));
    const full = replay(events);
    // Removing every later event changes nothing already computed.
    const cut = replay(
      events.filter((e) => e.t < 71),
      70,
    );
    expect(cut.frames).toEqual(full.frames.slice(0, 71));
    expect(cut.episodes).toEqual(replay(events, 70).episodes);
  }
});

test("observed depth obeys its budget identity", () => {
  for (const id of ids) {
    let before = 0;
    for (const row of m.budget(run(id).frames)) {
      expect(row.depth).toBe(
        before + row.added - row.consumed - row.withdrawn + row.coverage,
      );
      before = row.depth;
    }
  }
});

test("unobserved is distinct from empty, and an interruption hides the book", () => {
  const { frames, episodes } = run("gap");
  expect(frames[50].valid).toBe(false);
  expect(frames[50].depth.every((v) => v === null)).toBe(true);
  expect(frames[50].mid).toBeNull();
  expect(frames[70].valid).toBe(true);
  expect(episodes.some((e) => e.end === "censored-gap")).toBe(true);
  expect(run("pressure").frames[60].depth).toContain(null);
  expect(run("withdrawal").frames[10].depth[105 - LOW]).toBe(0);
});

test("the twins end on one book with different histories", () => {
  const a = run("twin-persistent").frames;
  const b = run("twin-churn").frames;
  const end = STEPS - 1;
  expect(a[end].depth).toEqual(b[end].depth);
  const level = 103 - LOW;
  expect(a[end].depth[level]).toBe(40);
  const memory = (f: typeof a) => m.memory(f, 20)[end][level];
  expect(memory(a).memory!).toBeGreaterThan(memory(b).memory! - 0.001);
  expect(memory(a).age!).toBeGreaterThan(memory(b).age! - 0.001);
  expect(memory(a).added!).toBeLessThan(memory(b).added!);
  const average = (f: typeof a) =>
    m.mean(f.slice(0, 100).map((x) => x.depth[level] ?? 0));
  expect(average(a)).toBeGreaterThan(3 * average(b));
});

test("scenarios show what they are named after", () => {
  const total = (id: ScenarioId, from: number, to: number) => {
    const part = run(id).frames.slice(from, to);
    return {
      updates: m.sum(part.map((f) => f.updates)),
      volume: m.sum(part.flatMap((f) => f.trades.map((t) => t.size))),
      depth: m.sum(part.at(-1)!.depth.map((v) => v ?? 0)),
      move: part.at(-1)!.mid! - part[0].mid!,
    };
  };
  const quiet = total("churn", 20, 50);
  const busy = total("churn", 60, 90);
  expect(busy.updates).toBeGreaterThan(2 * quiet.updates);
  expect(busy.volume).toBeLessThan(quiet.volume);
  expect(busy.depth).toBeLessThan(quiet.depth);
  expect(Math.abs(busy.move)).toBeLessThanOrEqual(1);
  expect(total("replenish", 20, 110).volume).toBeGreaterThan(500);
  expect(Math.abs(total("replenish", 20, 110).move)).toBeLessThanOrEqual(1);
  expect(total("withdrawal", 55, 70).move).toBeGreaterThanOrEqual(5);
  expect(total("withdrawal", 55, 70).volume).toBeLessThan(30);
});

test("memory, pressure and survival", () => {
  const { frames } = run("regime");
  const fast = m.pressure(frames, 1);
  frames.forEach((f, t) => {
    const expected = f.buy[20] + (t ? fast[t - 1].buy[20] / 2 : 0);
    expect(fast[t].buy[20]).toBeCloseTo(expected);
  });
  // Three spells: one ends at 1, one is censored at 2, one ends at 3.
  expect(
    m.survival([
      { duration: 1, ended: true },
      { duration: 2, ended: false },
      { duration: 3, ended: true },
    ]),
  ).toEqual([
    { t: 1, atRisk: 3, events: 1, survival: 1 - 1 / 3 },
    { t: 3, atRisk: 1, events: 1, survival: 0 },
  ]);
});

test("transport conserves mass and reports the unmatched part", () => {
  const flow = m.transport([10, 0, 0, 4], [0, 6, 0, 4]);
  expect(flow.moves).toEqual([{ from: 0, to: 1, mass: 6 }]);
  expect(flow).toMatchObject({ appeared: 0, disappeared: 4, work: 6 });
  expect(m.transport([1, 2], [1, 2]).moves).toEqual([]);
});

test("responses stay pending until their window has passed", () => {
  const events = generate(defaultParams("regime"));
  const early = m.responses(replay(events, 60).frames, 5);
  expect(early.filter((r) => r.status === "pending").length).toBeGreaterThan(0);
  for (const r of early) expect(r.status === "pending").toBe(r.step + 5 > 60);
  const late = m.responses(replay(events).frames, 5);
  for (const r of early.filter((r) => r.status === "ready"))
    expect(late.find((l) => l.step === r.step)!.score).toBe(r.score);
});

test("clocks, rasters, projections and analogues use only the past", () => {
  const events = generate(defaultParams("cycle"));
  const full = replay(events).frames;
  const part = replay(events, 79).frames;
  expect(m.clocks(part).total.surprisal).toEqual(
    m.clocks(full).total.surprisal.slice(0, 80),
  );
  expect(m.stateVectors(part)).toEqual(m.stateVectors(full).slice(0, 80));
  const bank = (f: typeof full) =>
    m.featureBank(f).map((s) => m.normalize(s.values, "robust"));
  expect(bank(part)).toEqual(bank(full).map((s) => s.slice(0, 80)));
  const found = m.analogues(m.stateVectors(part), 79, { horizon: 10 });
  expect(found.length).toBeGreaterThan(0);
  for (const f of found) expect(f.step + 10).toBeLessThanOrEqual(79);
  expect(m.ticks([4, 9, 10, 31], 10)).toEqual([2, 3]);
});

test("recurrence quantification", () => {
  const x = [[0], [1], [0], [1], [0], [1]];
  const r = m.recurrence(x, x, 0.5, 0);
  expect(r[0][0]).toBeNull();
  expect(r[0][2]).toBe(1);
  expect(r[0][1]).toBe(0);
  const q = m.quantify(r);
  expect(q.rate).toBeCloseTo(12 / 30);
  expect(q.determinism).toBe(1);
  expect(q.laminarity).toBe(0);
});

test("principal axes recover a dominant direction", () => {
  const rows = Array.from({ length: 20 }, (_, i) => [i, 2 * i]);
  const p = m.principalAxes(rows);
  expect(p.explained[0]).toBeCloseTo(1);
  expect(p.axes[0][1] / p.axes[0][0]).toBeCloseTo(2);
});

test("barcode, spectrum, phase folding and loop area", () => {
  expect(m.barcode([1, 5, 2, 4, 0])).toEqual([
    { peak: 1, birth: 5, death: 0 },
    { peak: 3, birth: 4, death: 2 },
  ]);
  const wave = Array.from({ length: 48 }, (_, t) => (t % 8 === 0 ? 8 : 0));
  const last = m.spectrogram(wave)[47] as number[];
  expect(last[m.periods.indexOf(8)]).toBeCloseTo(2);
  expect(last[m.periods.indexOf(6)]).toBeCloseTo(0);
  expect(m.fold(wave, 8).strength).toBeCloseTo(1);
  expect(m.fold(wave, 5).strength!).toBeLessThan(0.2);
  expect(m.peaks([0, 3, 1, 4, 0])).toEqual([1, 3]);
  expect(m.bin([[1], [3], [null]], 2)).toEqual([[2], [null]]);
  expect(m.bucket([null, null, 2, 3], 2)).toEqual([null, 5]);
});

test("new measures never read past the cursor", () => {
  const events = generate(defaultParams("replenish"));
  const part = replay(events, 40).frames;
  const full = replay(events).frames;
  const lags = m.triggeredAverage(part, 7);
  expect(lags.events).toBeGreaterThan(0);
  for (const trace of m.refillTraces(part))
    expect(trace.trace.slice(41 - trace.step).every((v) => v === null)).toBe(
      true,
    );
  expect(m.correlogram(part)).toEqual(m.correlogram(full).slice(0, 41));
  expect(m.sinceTrade(part)).toEqual(m.sinceTrade(full).slice(0, 41));
});

test("injected events change every dependent quantity", () => {
  const params = defaultParams("replenish");
  const changed = market({
    ...params,
    injections: [{ step: 50, kind: "sell", size: 40 }],
  });
  const base = market(params);
  expect(changed.frames.slice(0, 50)).toEqual(base.frames.slice(0, 50));
  expect(m.sum(changed.frames[50].sell)).toBe(40);
  expect(m.pressure(changed.frames, 20).at(-1)).not.toEqual(
    m.pressure(base.frames, 20).at(-1),
  );
});
