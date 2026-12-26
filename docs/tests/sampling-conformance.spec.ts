// Properties every registered sampling operator must satisfy.
import { expect, test } from "@playwright/test";
import { scenarios, stream, type ScenarioId } from "../data/market";
import { operators } from "../lib/sampling/registry";
import { createRunner, defaults, run } from "../lib/sampling/runner";

const ids = Object.keys(scenarios) as ScenarioId[];

test("identifiers are unique", () => {
  expect(new Set(operators.map((o) => o.id)).size).toBe(operators.length);
});

for (const op of operators) {
  test.describe(op.id, () => {
    test("hand-checked example closes where the page says", () => {
      const { events, params, closes } = op.example;
      expect(run(op, events, params).bars.map((b) => b.triggerSeq)).toEqual(
        closes,
      );
      expect(closes.length).toBeGreaterThan(0);
    });

    test("is deterministic and prefix invariant", () => {
      for (const id of ids) {
        const events = stream(id);
        const all = run(op, events, defaults(op)).bars;
        expect(run(op, events, defaults(op)).bars).toEqual(all);
        for (const cut of [1, 97, 301]) {
          const prefix = run(op, events.slice(0, cut), defaults(op)).bars;
          expect(prefix).toEqual(all.filter((b) => b.triggerSeq < cut));
        }
      }
    });

    test("resumes from a checkpoint", () => {
      const events = stream("mixed");
      const all = run(op, events, defaults(op)).bars;
      const first = createRunner(op, defaults(op));
      const bars = events.slice(0, 250).map((e) => first.push(e));
      const second = createRunner(
        op,
        defaults(op),
        JSON.parse(JSON.stringify(first.snapshot())),
      );
      bars.push(...events.slice(250).map((e) => second.push(e)));
      expect(bars.flatMap((s) => (s.closed ? [s.closed] : []))).toEqual(all);
    });

    test("never builds a bar across a gap", () => {
      const events = stream("gap");
      const at = events.findIndex((e) => e.kind === "gap");
      for (const bar of run(op, events, defaults(op)).bars)
        expect(bar.firstSeq > at || bar.lastSeq < at).toBe(true);
    });

    test("produces bars with finite values and rejects bad parameters", () => {
      const total = ids.reduce((sum, id) => {
        const { bars, steps } = run(op, stream(id), defaults(op));
        for (const s of steps)
          for (const v of [s.value, s.threshold])
            expect(v === null || Number.isFinite(v)).toBe(true);
        return sum + bars.length;
      }, 0);
      expect(total, "closes at least once on some scenario").toBeGreaterThan(0);
      for (const p of op.params)
        expect(() =>
          createRunner(op, { ...defaults(op), [p.key]: NaN }),
        ).toThrow();
    });
  });
}
