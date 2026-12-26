import type { Demo, Level, SequenceDemo, SpatialDemo } from "../types";
import { ID, param } from "./support-structure-common";

const massOf = (l: Level) => l.buy + l.sell;
const lv = (price: number, total: number) => ({
  price,
  buy: Math.ceil(total / 2),
  sell: Math.floor(total / 2),
});
export const exampleHistory = [2, 3, 18, 7, 4, 5, 6, 22, 9, 3, 2].map((m, i) =>
  lv(95 + i, m),
);

/** 1 where a price is significant under the chosen rule. */
export function significant(
  levels: Level[],
  p: Record<string, number>,
): number[] {
  const m = new Map(levels.map((l) => [l.price, massOf(l)]));
  const at = (x: number) => m.get(x) ?? 0;
  const all = levels.map(massOf);
  const sorted = [...all].sort((a, b) => a - b);
  const max = Math.max(0, ...all);
  const q = sorted[Math.max(0, Math.ceil(p.q * sorted.length) - 1)];
  return levels.map((l) => {
    const x = massOf(l);
    if (x <= 0) return 0;
    if (p.method === 0) return Number(x >= p.theta);
    if (p.method === 1) return Number(x >= p.f * max);
    if (p.method === 2) return Number(x >= q);
    if (p.method === 3)
      return Number(x > at(l.price - 1) && x >= at(l.price + 1));
    const near: number[] = [];
    for (let d = 1; d <= p.k; d++) near.push(at(l.price - d), at(l.price + d));
    const mean = near.reduce((a, b) => a + b, 0) / near.length;
    const sd = Math.sqrt(
      near.reduce((a, b) => a + (b - mean) ** 2, 0) / near.length,
    );
    return Number(sd > 0 && (x - mean) / sd >= p.z);
  });
}

const significance: SpatialDemo = {
  kind: "spatial",
  id: ID + "significant-levels",
  title: "Five rules for which prices are significant",
  params: [
    param(
      "method",
      "r",
      "Rule: 0 absolute, 1 of max, 2 quantile, 3 local max, 4 neighbour z",
      0,
      [0, 4, 1],
      "none",
      "Which definition is applied.",
      "Selects the next rule.",
    ),
    param(
      "theta",
      "\\theta",
      "Absolute threshold",
      10,
      [1, 100, 1],
      "units",
      "Rule 0.",
      "Fewer levels.",
    ),
    param(
      "f",
      "f",
      "Fraction of the maximum",
      0.5,
      [0.05, 1, 0.05],
      "none",
      "Rule 1.",
      "Fewer levels.",
    ),
    param(
      "q",
      "q",
      "Quantile",
      0.8,
      [0.05, 1, 0.05],
      "none",
      "Rule 2, nearest rank over listed prices.",
      "Fewer levels.",
    ),
    param(
      "k",
      "k",
      "Neighbourhood",
      2,
      [1, 10, 1],
      "ticks",
      "Rule 4: ticks each side.",
      "Wider comparison.",
    ),
    param(
      "z",
      "z",
      "Standard score",
      2,
      [0.5, 10, 0.5],
      "none",
      "Rule 4 threshold.",
      "Fewer levels.",
    ),
  ],
  compute(profile, p) {
    const perLevel = significant(profile.levels, p);
    const value = profile.levels.length
      ? perLevel.reduce((a, b) => a + b, 0)
      : null;
    return { value, perLevel, vars: { significantLevels: value } };
  },
  example: {
    profile: { close: 100, levels: exampleHistory },
    params: { method: 0, theta: 10, f: 0.5, q: 0.8, k: 2, z: 2 },
    value: 2,
  },
};

/** Track one detection per evaluation; -1 means nothing detected. */
const tracking: SequenceDemo = {
  kind: "sequence",
  id: ID + "level-tracking",
  title: "Identity of a moving level",
  inputLabel: "Detected centre at each evaluation in ticks, -1 for none",
  params: [
    param(
      "delta",
      "\\delta",
      "Largest shift",
      2,
      [0, 50, 1],
      "ticks",
      "A detection this close to a live level continues it.",
      "Fewer new identities.",
    ),
    param(
      "grace",
      "g",
      "Missed evaluations tolerated",
      1,
      [0, 50, 1],
      "steps",
      "A level survives this many evaluations without a match.",
      "Identities live longer.",
    ),
  ],
  compute(input, { delta, grace }) {
    let live: { id: number; center: number; missed: number }[] = [];
    let created = 0;
    const series = input.map((center) => {
      let chosen: (typeof live)[number] | undefined;
      if (center >= 0) {
        chosen = live
          .filter((l) => Math.abs(l.center - center) <= delta)
          .sort(
            (a, b) =>
              Math.abs(a.center - center) - Math.abs(b.center - center) ||
              a.id - b.id,
          )[0];
        if (!chosen) {
          chosen = { id: ++created, center, missed: 0 };
          live.push(chosen);
        }
        chosen.center = center;
      }
      live.forEach((l) => (l.missed = l === chosen ? 0 : l.missed + 1));
      live = live.filter((l) => l.missed <= grace);
      return chosen?.id ?? null;
    });
    return {
      value: input.length ? created : null,
      series,
      vars: { identities: created, live: live.length },
    };
  },
  example: {
    input: [100, 101, 101, 102, -1, 103, 110, 111],
    params: { delta: 2, grace: 1 },
    value: 2,
  },
};

/** Hysteresis lifecycle of one region from its strength at each evaluation. */
export function lifecycle(input: number[], p: Record<string, number>) {
  let state: "none" | "candidate" | "active" | "dormant" = "none";
  let seen = 0,
    formed = 0,
    run = 0,
    asleep = 0,
    strong = 0;
  let formations = 0,
    reactivations = 0,
    disappearances = 0;
  const states = input.map((x, i) => {
    const t = i + 1;
    if (state === "none" || state === "candidate") {
      if (x >= p.on) {
        if (state === "none") seen = t;
        state = "candidate";
        if (++run >= p.confirm) {
          state = "active";
          formed = t;
          formations++;
          strong = 1;
        }
      } else {
        state = "none";
        run = 0;
      }
    } else {
      if (state === "active" && x < p.off) state = "dormant";
      else if (state === "dormant" && x >= p.on) {
        state = "active";
        reactivations++;
      }
      if (x >= p.off) strong++;
      asleep = state === "dormant" ? asleep + 1 : 0;
      if (asleep > p.grace) {
        state = "none";
        run = 0;
        asleep = 0;
        disappearances++;
      }
    }
    return state as string;
  });
  const end = state as string;
  const live = end === "active" || end === "dormant";
  return {
    states,
    live,
    age: live ? input.length - formed : null,
    ageSinceSeen: live ? input.length - seen : null,
    persistence: live ? strong / (input.length - formed + 1) : null,
    dormant: live ? asleep : null,
    formedAt: formations ? formed : null,
    formations,
    reactivations,
    disappearances,
  };
}

const full = [2, 9, 12, 11, 3, 2, 10, 12, 1, 1, 1, 9];
const lifeDemo = (
  slug: string,
  title: string,
  key: "formedAt" | "age" | "persistence" | "dormant" | "disappearances",
  input: number[],
  value: number,
): SequenceDemo => ({
  kind: "sequence",
  id: ID + slug,
  title,
  inputLabel: "Region strength at each evaluation",
  params: [
    param(
      "on",
      "\\theta_{on}",
      "Entry threshold",
      8,
      [1, 100, 1],
      "units",
      "Strength needed to form or reactivate.",
      "Harder to form.",
    ),
    param(
      "off",
      "\\theta_{off}",
      "Exit threshold",
      5,
      [0, 100, 1],
      "units",
      "Below this an active level turns dormant.",
      "Turns dormant sooner.",
    ),
    param(
      "confirm",
      "k",
      "Confirmation",
      2,
      [1, 20, 1],
      "steps",
      "Consecutive evaluations required to form.",
      "Later formation.",
    ),
    param(
      "grace",
      "g",
      "Dormancy tolerated",
      2,
      [0, 50, 1],
      "steps",
      "Dormant evaluations before disappearance.",
      "Levels survive longer.",
    ),
  ],
  compute(values, p) {
    const { states, ...rest } = lifecycle(values, p);
    return {
      value: rest[key],
      series: states.map((s) =>
        ["none", "candidate", "dormant", "active"].indexOf(s),
      ),
      vars: {
        state: states.at(-1) ?? null,
        ...rest,
        live: rest.live ? "yes" : "no",
      },
    };
  },
  example: { input, params: { on: 8, off: 5, confirm: 2, grace: 2 }, value },
});

const strength: SequenceDemo = {
  kind: "sequence",
  id: ID + "level-strength-change",
  title: "Strengthening and weakening",
  inputLabel: "Region strength at each evaluation",
  params: [],
  compute(input) {
    const series = input.map((x, i) => (i ? x - input[i - 1] : null));
    const up = series.reduce<number>((a, d) => a + Math.max(d ?? 0, 0), 0);
    const down = series.reduce<number>((a, d) => a + Math.max(-(d ?? 0), 0), 0);
    const value = series.at(-1) ?? null;
    return { value, series, vars: { gained: up, lost: down, net: up - down } };
  },
  example: { input: [10, 14, 14, 9], params: {}, value: -5 },
};

const exhaustion: SequenceDemo = {
  kind: "sequence",
  id: ID + "level-exhaustion",
  title: "Share of a level's size consumed and not replaced",
  inputLabel: "Quantity executed against the level in each interaction",
  params: [
    param(
      "m0",
      "M_0",
      "Starting strength",
      30,
      [1, 1000, 1],
      "units",
      "Size of the level at formation.",
      "Exhausts more slowly.",
    ),
    param(
      "rho",
      "\\rho",
      "Replaced share",
      0.5,
      [0, 1, 0.05],
      "none",
      "Share of consumption that reappears.",
      "Exhausts more slowly.",
    ),
  ],
  compute(input, { m0, rho }) {
    let used = 0;
    const series = input.map((c) => {
      used += c;
      return Math.min(1, ((1 - rho) * used) / m0);
    });
    const value = series.at(-1) ?? null;
    return {
      value,
      series,
      vars: {
        executed: used,
        remaining: value === null ? null : m0 * (1 - value),
      },
    };
  },
  example: { input: [12, 8, 10], params: { m0: 30, rho: 0.5 }, value: 0.5 },
};

const migration: SequenceDemo = {
  kind: "sequence",
  id: ID + "level-migration",
  title: "Net movement and path length of a level centre",
  inputLabel: "Centre of one tracked level at each evaluation, in ticks",
  params: [],
  compute(input) {
    const series = input.map((c) => c - input[0]);
    const path = input.reduce(
      (a, c, i) => a + (i ? Math.abs(c - input[i - 1]) : 0),
      0,
    );
    const value = input.length > 1 ? series.at(-1)! : null;
    return {
      value,
      series,
      vars: {
        net: value,
        pathLength: path,
        directness: path && value !== null ? Math.abs(value) / path : null,
      },
    };
  },
  example: { input: [100, 101, 103, 102, 104], params: {}, value: 4 },
};

export type Episode = {
  from: 1 | -1;
  entry: number;
  depth: number;
  deepest: number;
  recovered: number | null;
  outcome: "open" | "rejected" | "passed";
};

/** d is price minus level centre at each step. Zone is |d| <= w. */
export function episodes(d: number[], w: number, confirm: number): Episode[] {
  const out: Episode[] = [];
  let open: Episode | null = null;
  for (let i = 1; i < d.length; i++) {
    if (!open) {
      const prev = d[i - 1];
      if (Math.abs(prev) <= w) continue;
      const from = prev > 0 ? 1 : -1;
      if (from * d[i] > w) continue;
      open = {
        from,
        entry: i + 1,
        depth: 0,
        deepest: i + 1,
        recovered: null,
        outcome: "open",
      };
      out.push(open);
    }
    const depth: number = w - open.from * d[i];
    if (depth > open.depth) {
      open.depth = depth;
      open.deepest = i + 1;
      open.recovered = null;
    }
    if (open.recovered === null && open.from * d[i] > w)
      open.recovered = i + 1 - open.deepest;
    if (open.from * d[i] >= w + confirm) open.outcome = "rejected";
    else if (-open.from * d[i] >= w + confirm) open.outcome = "passed";
    if (open.outcome !== "open") open = null;
  }
  return out;
}

const visitDemo = (
  slug: string,
  title: string,
  pick: (e: Episode[], n: number) => number | null,
  input: number[],
  value: number,
): SequenceDemo => ({
  kind: "sequence",
  id: ID + slug,
  title,
  inputLabel: "Price minus level centre at each step, in ticks",
  params: [
    param(
      "w",
      "w",
      "Zone half-width",
      1,
      [0, 50, 1],
      "ticks",
      "Price is in the zone within this distance.",
      "Wider zone.",
    ),
    param(
      "confirm",
      "D",
      "Confirmation displacement",
      2,
      [1, 50, 1],
      "ticks",
      "Distance beyond the boundary that resolves an episode.",
      "Later resolution.",
    ),
  ],
  compute(values, { w, confirm }) {
    const list = episodes(values, w, confirm);
    const count = (o: string) => list.filter((e) => e.outcome === o).length;
    const last = list.at(-1);
    return {
      value: pick(list, values.length),
      vars: {
        interactions: list.length,
        revisits: Math.max(0, list.length - 1),
        rejected: count("rejected"),
        passed: count("passed"),
        unresolved: count("open"),
        lastEntryStep: last?.entry ?? null,
        stepsSinceLastEntry: last ? values.length - last.entry : null,
        lastDepth: last?.depth ?? null,
        lastRecoverySteps: last?.recovered ?? null,
      },
    };
  },
  example: { input, params: { w: 1, confirm: 2 }, value },
});

const path = [5, 3, 1, 0, 2, 4, 6, 1, -2, -4, -5];

export const demos: Demo[] = [
  significance,
  tracking,
  lifeDemo(
    "level-formation",
    "Evaluation at which the latest level formed",
    "formedAt",
    full.slice(0, 8),
    3,
  ),
  strength,
  lifeDemo(
    "level-age",
    "Evaluations since formation",
    "age",
    full.slice(0, 8),
    5,
  ),
  lifeDemo(
    "level-persistence",
    "Share of its life a level stayed above the exit threshold",
    "persistence",
    full.slice(0, 8),
    2 / 3,
  ),
  lifeDemo(
    "level-dormancy",
    "Current dormant run",
    "dormant",
    full.slice(0, 6),
    2,
  ),
  lifeDemo(
    "level-disappearance",
    "Number of disappearances",
    "disappearances",
    full,
    1,
  ),
  migration,
  visitDemo(
    "level-interactions",
    "Episodes of price entering the zone",
    (e) => e.length,
    path,
    2,
  ),
  visitDemo(
    "rejection-frequency",
    "Rejected share of resolved episodes",
    (e) => {
      const done = e.filter((x) => x.outcome !== "open");
      return done.length
        ? done.filter((x) => x.outcome === "rejected").length / done.length
        : null;
    },
    path,
    0.5,
  ),
  visitDemo(
    "penetration-depth",
    "Deepest penetration of the latest episode",
    (e) => e.at(-1)?.depth ?? null,
    path,
    5,
  ),
  visitDemo(
    "recovery-duration",
    "Steps from the deepest point back out",
    (e) => e.at(-1)?.recovered ?? null,
    [5, 1, -1, 0, 2, 4],
    2,
  ),
  exhaustion,
];
