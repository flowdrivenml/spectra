import { expect, test } from "@playwright/test";
import {
  MEMORY_BUDGET_MIB,
  TRIALS,
  baselineConfig,
  evaluate,
  history,
  memoryMib,
  model,
  study,
  violation,
  workloads,
} from "../data/benchmark/explorer";
import {
  bestSoFar,
  cardinality,
  countSpace,
  dominates,
  eligible,
  exportDataset,
  feasible,
  objectiveKeys,
  objectives,
  paretoFront,
  parseImport,
  preferred,
  type Config,
  type Metrics,
  type Parameter,
  type Ranked,
} from "../lib/benchmark/optimize";
import {
  extras,
  spaceConstraints,
  spaceParameters,
  type Rules,
} from "../lib/benchmark/space";

const rules: Rules = {
  sequential: true,
  queue: true,
  ladder: false,
  budgetGib: 0,
};

/** Independent count: expand every tuple, drop inactive values, use a set. */
function brute(parameters: Parameter[], ok: (c: Config) => boolean) {
  let tuples: Config[] = [{}];
  for (const p of parameters)
    tuples = tuples.flatMap((t) =>
      p.values.map((v) => ({ ...t, [p.name]: v })),
    );
  const distinct = new Set<string>();
  for (const t of tuples) {
    const c = { ...t };
    for (const p of parameters) if (p.active && !p.active(t)) delete c[p.name];
    if (ok(c)) distinct.add(JSON.stringify(c));
  }
  return distinct.size;
}

test("the worked example has 24,300 tuples and 9,990 valid configurations", () => {
  expect(cardinality(spaceParameters)).toBe(3 * 6 * 5 * 5 * 3 * 3 * 3 * 2);
  expect(cardinality(spaceParameters)).toBe(24_300);
  const count = countSpace(spaceParameters, spaceConstraints(rules));
  // sequential 270, rayon 1620, dedicated 8100.
  expect(count.valid).toBe(270 + 1620 + 8100);
  expect(count.valid).toBe(9990);
  const rejected = Object.values(count.rejected).reduce((a, b) => a + b, 0);
  expect(count.valid + count.duplicates + rejected).toBe(count.product);
});

test("counting agrees with brute force for every rule combination", () => {
  const parameters = [...spaceParameters, extras[0]];
  for (const sequential of [false, true])
    for (const ladder of [false, true])
      for (const budgetGib of [0, 1]) {
        const constraints = spaceConstraints({
          ...rules,
          sequential,
          ladder,
          budgetGib,
        });
        expect(countSpace(parameters, constraints).valid).toBe(
          brute(parameters, (c) => constraints.every((k) => k.ok(c))),
        );
      }
});

const rows: Ranked[] = Array.from({ length: 200 }, (_, i) => ({
  id: String(i),
  status: "ok",
  config: {},
  // Deterministic small values, with ties and exact repeats.
  metrics: {
    throughput: 1 + ((i * 7) % 13),
    p99_us: 1 + ((i * 11) % 17),
    memory_mib: 1 + ((i * 5) % 7),
    core_seconds: 1 + ((i * 3) % 5),
  },
}));

test("Pareto front agrees with a brute-force definition", () => {
  const atLeast = (a: Metrics, b: Metrics, k: keyof Metrics) =>
    objectives[k].goal === "max" ? a[k] >= b[k] : a[k] <= b[k];
  for (const keys of [
    ["throughput"],
    ["throughput", "memory_mib"],
    ["p99_us", "core_seconds"],
    objectiveKeys,
  ] as const) {
    const front = new Set(paretoFront(rows, keys).map((r) => r.id));
    for (const b of rows) {
      const dominated = rows.some(
        (a) =>
          keys.every((k) => atLeast(a.metrics, b.metrics, k)) &&
          keys.some((k) => !atLeast(b.metrics, a.metrics, k)),
      );
      expect(front.has(b.id)).toBe(!dominated);
    }
  }
});

test("dominance is strict, and limits and preferences behave", () => {
  const m = rows[0].metrics;
  expect(dominates(m, m, objectiveKeys)).toBe(false);
  expect(
    dominates({ ...m, throughput: m.throughput + 1 }, m, objectiveKeys),
  ).toBe(true);
  expect(
    feasible(rows, { memory_mib: 3 }).every((r) => r.metrics.memory_mib <= 3),
  ).toBe(true);
  expect(preferred(rows, { memory_mib: 1 })!.metrics.memory_mib).toBe(1);
  const choice = preferred(rows, { throughput: 1, p99_us: 1 })!;
  expect(
    rows.some((r) =>
      dominates(r.metrics, choice.metrics, ["throughput", "p99_us"]),
    ),
  ).toBe(false);
});

test("the illustrative dataset is deterministic and consistent", () => {
  for (const w of workloads) {
    const data = study(w);
    expect(data).toEqual(study(w));
    expect(data.results).toHaveLength(TRIALS);
    expect(data.results[0].status).toBe("ok");
    expect(
      new Set(data.results.map((r) => JSON.stringify(r.config))).size,
    ).toBe(TRIALS);
    const seen = new Set(data.results.map((r) => r.status));
    expect(seen.size).toBe(6);
    for (const r of data.results) {
      if (r.status !== "ok") {
        expect(r.reason).toBeTruthy();
        expect(r.metrics).toBeUndefined();
        continue;
      }
      expect(violation(r.config)).toBeUndefined();
      expect(memoryMib(r.config, w)).toBeLessThanOrEqual(MEMORY_BUDGET_MIB);
      const total = Object.values(r.stages!).reduce((a, b) => a + b, 0);
      expect(r.metrics!.throughput * total).toBeCloseTo(1e9, 3);
      expect(r.metrics!.core_seconds).toBeCloseTo(
        total * Number(r.config.workers) * 1e-3,
        9,
      );
    }
    const trace = bestSoFar(data.results, "throughput") as number[];
    expect(trace.every((v, i) => i === 0 || v >= trace[i - 1])).toBe(true);
    expect(trace.at(-1)).toBe(
      Math.max(...eligible(data.results).map((r) => r.metrics.throughput)),
    );
  }
});

test("invalid configurations are not executed; history uses the same model", () => {
  const w = workloads[0];
  const r = evaluate({ ...baselineConfig, workers: 4 }, w, "x");
  expect(r.status).toBe("invalid");
  expect(r.metrics).toBeUndefined();
  const rowsOfHistory = history(baselineConfig, w, "memory_mib");
  expect(rowsOfHistory.map((x) => x.median)).toEqual(
    Array(8).fill(model(baselineConfig, w).metrics.memory_mib),
  );
});

test("an exported dataset imports unchanged", () => {
  const data = study(workloads[0]);
  expect(parseImport(exportDataset(data))).toEqual(
    JSON.parse(JSON.stringify(data)),
  );
});

test("import rejects malformed, hostile and oversized files", () => {
  const ok = {
    id: "a",
    status: "ok",
    config: { k: 1 },
    metrics: { throughput: 1, p99_us: 1, memory_mib: 1, core_seconds: 1 },
  };
  const file = (results: unknown, extra = {}) =>
    JSON.stringify({
      schema: "spectra-benchmark/0",
      title: "t",
      workload: "w",
      hardware: "h",
      results,
      ...extra,
    });
  expect(parseImport(file([ok])).results).toHaveLength(1);
  const bad: [string, RegExp][] = [
    ["{", /not valid JSON/],
    ["[]", /object/],
    [file([ok], { schema: "other" }), /schema/],
    [file([ok], { extra: 1 }), /unknown field/],
    [file([]), /1 to 2000/],
    [file(Array(2001).fill(ok)), /1 to 2000/],
    [file([ok, ok]), /repeated/],
    [file([{ ...ok, status: "great" }]), /status/],
    [file([{ ...ok, status: "failed", reason: "r" }]), /no measurements/],
    [file([{ id: "a", status: "failed", config: {} }]), /reason/],
    [
      file([{ ...ok, metrics: { ...ok.metrics, throughput: -1 } }]),
      /above zero/,
    ],
    [file([{ ...ok, metrics: { ...ok.metrics, p99_us: "1" } }]), /above zero/],
    [file([{ ...ok, config: { k: { nested: 1 } } }]), /string, finite number/],
    [file([ok]).replace('"k":1', '"__proto__":1'), /forbidden key/],
    [file([{ ...ok, id: "x".repeat(201) }]), /200 characters/],
    ["x".repeat(1_000_001), /1 MB/],
  ];
  for (const [source, message] of bad)
    expect(() => parseImport(source)).toThrow(message);
  // Markup is only ever a string: React escapes it when rendered.
  const markup = "<img src=x onerror=alert(1)>";
  expect(parseImport(file([{ ...ok, id: markup }])).results[0].id).toBe(markup);
});
