// Proposed, uncalibrated models behind the three systems views. Every constant
// here is invented or assumed for illustration; nothing is a measurement.

// ---------------------------------------------------------------- scheduling

export type Operator = {
  name: string;
  /** ns per trade event */
  alpha: number;
  /** ns per depth update */
  beta: number;
  /** µs per bar */
  gamma: number;
  /** ms of fixed cost */
  delta: number;
  stateMb: number;
  /** consumes the shared withdrawal stream */
  shared?: boolean;
};

export const workload = { events: 1e6, updates: 1e7, bars: 2000 };

export const operators: Operator[] = [
  {
    name: "Trade EW family",
    alpha: 40,
    beta: 0,
    gamma: 2,
    delta: 2,
    stateMb: 4,
  },
  {
    name: "Trade entropy",
    alpha: 120,
    beta: 0,
    gamma: 20,
    delta: 2,
    stateMb: 16,
  },
  {
    name: "Withdrawal burstiness",
    alpha: 0,
    beta: 6,
    gamma: 5,
    delta: 1,
    stateMb: 8,
    shared: true,
  },
  {
    name: "Depth rolling windows",
    alpha: 0,
    beta: 22,
    gamma: 40,
    delta: 4,
    stateMb: 180,
  },
  {
    name: "Withdrawal intensity",
    alpha: 0,
    beta: 4,
    gamma: 5,
    delta: 1,
    stateMb: 6,
    shared: true,
  },
  { name: "Absorption", alpha: 150, beta: 8, gamma: 10, delta: 3, stateMb: 40 },
  {
    name: "Withdrawal exhaustion",
    alpha: 0,
    beta: 9,
    gamma: 30,
    delta: 1,
    stateMb: 24,
    shared: true,
  },
  { name: "Footprints", alpha: 90, beta: 0, gamma: 60, delta: 2, stateMb: 60 },
  {
    name: "Spread statistics",
    alpha: 0,
    beta: 3,
    gamma: 5,
    delta: 1,
    stateMb: 2,
  },
];

/** The shared dependency: withdrawal observations derived from depth updates. */
export const dependency: Operator = {
  name: "Withdrawal observations",
  alpha: 0,
  beta: 12,
  gamma: 0,
  delta: 2,
  stateMb: 30,
};

/** C = αN_events + βN_updates + γN_bars + δ, in milliseconds. */
export function predictedCost(op: Operator, w = workload) {
  return (
    (op.alpha * w.events + op.beta * w.updates) / 1e6 +
    (op.gamma * w.bars) / 1e3 +
    op.delta
  );
}

// Fixed relative estimate errors in [-1, 1], so that runs are repeatable.
const bias = [0.2, -0.5, 0.4, -0.7, 0.9, 0.6, -0.3, 1, -0.9];
const dependencyBias = 0.5;

export type Assignment = "naive" | "greedy" | "lpt";

export type ScheduleInput = {
  workers: number;
  strategy: Assignment;
  /** keep the shared dependency and its consumers in one indivisible unit */
  together: boolean;
  /** largest relative error of an estimate, 0 to 1 */
  error: number;
  /** slowdown per additional busy worker */
  contention: number;
};

export type Segment = {
  name: string;
  op: number;
  start: number;
  end: number;
};

export function schedule(input: ScheduleInput) {
  const { workers, strategy, together, error, contention } = input;
  const actual = (ms: number, b: number) => ms * (1 + error * b);
  type Item = { op: number; name: string; predicted: number; actual: number };
  const item = (i: number): Item => ({
    op: i,
    name: operators[i].name,
    predicted: predictedCost(operators[i]),
    actual: actual(predictedCost(operators[i]), bias[i]),
  });
  const depItem: Item = {
    op: -1,
    name: dependency.name,
    predicted: predictedCost(dependency),
    actual: actual(predictedCost(dependency), dependencyBias),
  };
  const all = operators.map((_, i) => item(i));
  const consumers = all.filter((x) => operators[x.op].shared);
  // A unit is what the scheduler may place on a worker as a whole.
  let units: Item[][] = all.map((x) => [x]);
  if (together) {
    const first = consumers[0].op;
    units = units.flatMap(([x]) =>
      x.op === first ? [consumers] : operators[x.op].shared ? [] : [[x]],
    );
  }
  const needsDep = (u: Item[]) => u.some((x) => operators[x.op].shared);
  const bins = Array.from({ length: workers }, () => ({
    items: [] as Item[],
    predicted: 0,
    dep: false,
  }));
  // The marginal cost includes the dependency only if this worker lacks it.
  const marginal = (u: Item[], bin: (typeof bins)[number]) =>
    u.reduce((s, x) => s + x.predicted, 0) +
    (needsDep(u) && !bin.dep ? depItem.predicted : 0);
  const order =
    strategy === "lpt"
      ? [...units].sort((a, b) => marginal(b, bins[0]) - marginal(a, bins[0]))
      : units;
  order.forEach((unit, i) => {
    let target = bins[i % workers];
    if (strategy !== "naive")
      target = bins.reduce((best, bin) =>
        bin.predicted + marginal(unit, bin) <
        best.predicted + marginal(unit, best)
          ? bin
          : best,
      );
    target.predicted += marginal(unit, target);
    if (needsDep(unit) && !target.dep) {
      target.dep = true;
      target.items.push(depItem);
    }
    target.items.push(...unit);
  });
  const busy = bins.filter((b) => b.items.length).length;
  const slow = 1 + contention * Math.max(0, busy - 1);
  const lanes = bins.map((bin) => {
    let t = 0;
    const segments: Segment[] = bin.items.map((x) => {
      const start = t;
      t += x.actual * slow;
      return { name: x.name, op: x.op, start, end: t };
    });
    return { segments, load: t, predicted: bin.predicted };
  });
  const makespan = Math.max(...lanes.map((l) => l.load));
  const work = lanes.reduce((s, l) => s + l.load, 0);
  const copies = bins.filter((b) => b.dep).length;
  const stateMb =
    operators.reduce((s, o) => s + o.stateMb, 0) + copies * dependency.stateMb;
  // Input batches are shared and counted once; each busy worker has an output buffer.
  const memoryMb = stateMb + 64 + 8 * busy;
  return {
    lanes,
    makespan,
    idle: makespan * workers - work,
    utilization: work / (makespan * workers),
    predictedMakespan: Math.max(...lanes.map((l) => l.predicted)),
    copies,
    memoryMb,
  };
}

// ---------------------------------------------------------------- order book

export type BookInput = {
  /** active price levels per side */
  levels: number;
  /** fraction of ticks within the occupied span that hold a level */
  density: number;
  /** level updates applied per read */
  updatesPerRead: number;
  /** range travelled by the mid price over the run, in ticks */
  movement: number;
  /** memory available to one book, both sides */
  budgetKib: number;
  /** levels per side returned by a read */
  depth: number;
  /** dense ladder rescans from the band edge instead of the previous best */
  edgeRescan: boolean;
};

export type BookRow = {
  key: "btree" | "dense" | "paged" | "vector";
  name: string;
  update: number;
  read: number;
  cycle: number;
  snapshot: number;
  bytes: number;
  fits: boolean;
  /** share of the required price range the structure can hold */
  coverage: number;
};

export const bookAssumptions = {
  slotBytes: 16,
  lineBytes: 64,
  sequential: 0.25,
  fanout: 8,
  treeFill: 0.7,
  pageSlots: 256,
  removeBest: 0.02,
  shifting: 0.2,
  updateDistance: 50,
};

export function compareBooks(input: BookInput): BookRow[] {
  const a = bookAssumptions;
  const { levels: L, density: rho, depth, updatesPerRead: u } = input;
  const k = Math.min(depth, L);
  const perLine = a.lineBytes / a.slotBytes;
  const span = L / rho;
  const need = Math.ceil(span + input.movement);
  const budget = input.budgetKib * 1024;
  const scan = (slots: number) => a.sequential * Math.ceil(slots / perLine);
  // Sequential lines after the first, which is a random access.
  const tail = (slots: number) =>
    a.sequential * Math.max(0, Math.ceil(slots / perLine) - 1);

  const h = Math.max(1, Math.ceil(Math.log(L + 1) / Math.log(a.fanout)));
  const tree = {
    update: 2 * h,
    read: h + Math.ceil(k / a.fanout),
    snapshot: 2 * L * 2 * h,
    bytes: (2 * L * a.slotBytes) / a.treeFill,
  };

  const W = Math.max(
    1,
    Math.min(Math.floor(budget / (2 * a.slotBytes)), 2 * need),
  );
  const rescan = input.edgeRescan ? scan(W / 2) : scan(1 / rho);
  const dense = {
    update: 1 + a.removeBest * rescan,
    read: 1 + tail(k / rho),
    snapshot: scan(2 * W) + 2 * L,
    bytes: 2 * W * a.slotBytes,
  };

  // Expected pages holding at least one level, per side.
  const pages = Math.max(
    1,
    Math.ceil((span / a.pageSlots) * (1 - Math.exp(-rho * a.pageSlots))),
  );
  const paged = {
    update: 2 + a.removeBest * scan(1 / rho),
    read: 2 + tail(k / rho),
    snapshot: 2 * L * 2,
    bytes:
      2 *
      (pages * a.pageSlots * a.slotBytes + 8 * Math.ceil(need / a.pageSlots)),
  };

  const distance = Math.min(L / 2, a.updateDistance);
  const vector = {
    update: 0.5 * Math.log2(L + 1) + a.shifting * scan(distance),
    read: 1 + tail(k),
    snapshot: scan(2 * L),
    bytes: 2 * L * a.slotBytes * 1.5,
  };

  const row = (
    key: BookRow["key"],
    name: string,
    v: { update: number; read: number; snapshot: number; bytes: number },
    coverage = 1,
  ): BookRow => ({
    key,
    name,
    ...v,
    cycle: u * v.update + v.read,
    fits: v.bytes <= budget,
    coverage,
  });
  return [
    row("btree", "B-tree map", tree),
    row("dense", "Dense ladder", dense, Math.min(1, W / need)),
    row("paged", "Paged ladder", paged),
    row("vector", "Sorted vector", vector),
  ];
}

// ---------------------------------------------------------------- CPU vs GPU

export const machine = {
  /** arithmetic operations per second per CPU core */
  coreRate: 4e9,
  /** host memory bandwidth, bytes per second */
  hostBandwidth: 4e10,
  cpuOverhead: 1e-5,
  /** host-device link, bytes per second */
  link: 1.2e10,
  /** whole-device operations per second when all lanes are busy */
  gpuRate: 8e11,
  gpuLanes: 4096,
  /** setup plus launch, seconds */
  gpuOverhead: 1.1e-4,
  deviceBytes: 16e9,
};

export type GpuInput = {
  /** arithmetic operations per item */
  ops: number;
  bytesIn: number;
  bytesOut: number;
  /** independent chains that may advance at the same time */
  chains: number;
  cores: number;
  /** input already resides on the device */
  resident: boolean;
  /** transfers and kernel fully pipelined */
  overlap: boolean;
};

export function cpuTime(n: number, i: GpuInput, m = machine) {
  const compute = (n * i.ops) / (m.coreRate * Math.min(i.cores, i.chains));
  const memory = (n * (i.bytesIn + i.bytesOut)) / m.hostBandwidth;
  return {
    compute,
    memory,
    overhead: m.cpuOverhead,
    total: compute + memory + m.cpuOverhead,
  };
}

export function gpuTime(n: number, i: GpuInput, m = machine) {
  const transferIn = i.resident ? 0 : (n * i.bytesIn) / m.link;
  const kernel = (n * i.ops) / (m.gpuRate * Math.min(1, i.chains / m.gpuLanes));
  const transferOut = (n * i.bytesOut) / m.link;
  const body = i.overlap
    ? Math.max(transferIn, kernel, transferOut)
    : transferIn + kernel + transferOut;
  return {
    transferIn,
    kernel,
    transferOut,
    overhead: m.gpuOverhead,
    total: body + m.gpuOverhead,
  };
}

/** Smallest workload from which the GPU is faster, or null if never. */
export function breakEven(i: GpuInput, m = machine) {
  const perItem = (f: typeof cpuTime) => f(1e9, i, m).total - f(0, i, m).total;
  const cpu = perItem(cpuTime) / 1e9;
  const gpu = (gpuTime(1e9, i, m).total - gpuTime(0, i, m).total) / 1e9;
  if (gpu >= cpu) return null;
  return Math.max(0, (m.gpuOverhead - m.cpuOverhead) / (cpu - gpu));
}
