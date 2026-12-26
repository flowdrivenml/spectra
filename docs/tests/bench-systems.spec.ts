import { expect, test } from "@playwright/test";
import {
  breakEven,
  compareBooks,
  cpuTime,
  dependency,
  gpuTime,
  operators,
  predictedCost,
  schedule,
  type BookInput,
  type GpuInput,
  type ScheduleInput,
} from "../lib/benchmark/systems";

const base: ScheduleInput = {
  workers: 3,
  strategy: "lpt",
  together: true,
  error: 0,
  contention: 0,
};

test("predicted cost follows the additive model", () => {
  const op = { name: "x", alpha: 40, beta: 12, gamma: 2, delta: 3, stateMb: 1 };
  // 40 ms + 120 ms + 4 ms + 3 ms
  expect(predictedCost(op)).toBeCloseTo(167);
});

test("schedules place every operator once and respect the bounds", () => {
  const total = [...operators, dependency].reduce(
    (s, o) => s + predictedCost(o),
    0,
  );
  for (const together of [true, false])
    for (const strategy of ["naive", "greedy", "lpt"] as const)
      for (let workers = 1; workers <= 8; workers++) {
        const r = schedule({ ...base, workers, strategy, together });
        const names = r.lanes.flatMap((l) => l.segments.map((s) => s.name));
        expect(names.filter((n) => n !== dependency.name).sort()).toEqual(
          operators.map((o) => o.name).sort(),
        );
        expect(names.filter((n) => n === dependency.name)).toHaveLength(
          r.copies,
        );
        expect(r.makespan).toBeGreaterThanOrEqual(total / workers - 1e-6);
        expect(r.idle).toBeGreaterThanOrEqual(-1e-6);
        if (together) expect(r.copies).toBe(1);
      }
});

test("longest first beats equal counts on the default workload", () => {
  const naive = schedule({ ...base, strategy: "naive" });
  expect(schedule(base).makespan).toBeLessThan(naive.makespan);
});

test("splitting a dependency costs memory and repeated work", () => {
  const split = schedule({ ...base, workers: 8, together: false });
  const grouped = schedule({ ...base, workers: 8 });
  expect(split.copies).toBeGreaterThan(1);
  const busy = (r: typeof split) =>
    r.lanes.filter((l) => l.segments.length).length;
  expect(
    split.memoryMb - 8 * busy(split) - (grouped.memoryMb - 8 * busy(grouped)),
  ).toBe((split.copies - 1) * dependency.stateMb);
});

test("contention makes operator costs non-additive", () => {
  const r = schedule({ ...base, contention: 0.1 });
  expect(r.makespan).toBeCloseTo(schedule(base).makespan * 1.2);
  expect(r.predictedMakespan).toBeCloseTo(schedule(base).predictedMakespan);
});

const book: BookInput = {
  levels: 512,
  density: 0.1,
  updatesPerRead: 10,
  movement: 1000,
  budgetKib: 1024,
  depth: 10,
  edgeRescan: false,
};
const rows = (change: Partial<BookInput> = {}) =>
  Object.fromEntries(
    compareBooks({ ...book, ...change }).map((r) => [r.key, r]),
  );

test("a dense ladder loses coverage when the range outgrows the budget", () => {
  expect(rows().dense.coverage).toBe(1);
  const tight = rows({ movement: 1e6, budgetKib: 64 }).dense;
  expect(tight.coverage).toBeLessThan(0.01);
  expect(tight.bytes).toBeLessThanOrEqual(64 * 1024);
});

test("sparsity penalizes dense scans but not ordered maps", () => {
  const sparse = rows({ density: 0.001, budgetKib: 65536 });
  const dense = rows({ density: 1, budgetKib: 65536 });
  expect(sparse.dense.read).toBeGreaterThan(dense.dense.read);
  expect(sparse.btree.cycle).toBe(dense.btree.cycle);
  expect(sparse.vector.cycle).toBe(dense.vector.cycle);
  expect(rows({ edgeRescan: true }).dense.update).toBeGreaterThan(
    rows().dense.update,
  );
});

const gpu: GpuInput = {
  ops: 128,
  bytesIn: 16,
  bytesOut: 8,
  chains: 1e6,
  cores: 8,
  resident: false,
  overlap: false,
};

test("GPU time is the sum of its stages, or their maximum with overlap", () => {
  const s = gpuTime(1e6, gpu);
  expect(s.total).toBeCloseTo(
    s.transferIn + s.kernel + s.transferOut + s.overhead,
  );
  const o = gpuTime(1e6, { ...gpu, overlap: true });
  expect(o.total).toBeCloseTo(
    Math.max(o.transferIn, o.kernel, o.transferOut) + o.overhead,
  );
});

test("the two times are equal at the break-even size", () => {
  const n = breakEven(gpu)!;
  expect(n).toBeGreaterThan(0);
  expect(gpuTime(n, gpu).total).toBeCloseTo(cpuTime(n, gpu).total, 9);
  expect(gpuTime(n * 2, gpu).total).toBeLessThan(cpuTime(n * 2, gpu).total);
});

test("a single sequential chain never breaks even", () => {
  expect(breakEven({ ...gpu, chains: 1 })).toBeNull();
});
