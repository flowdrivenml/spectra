// Recurrence quantification and zero-dimensional persistence of short series.
import { none, param, parts, sequence, show, sum } from "./geometry-common";

export type Matrix = number[][];

/** R_ij = 1 when states i and j are within eps and more than w steps apart. */
export const recurrence = (x: number[], eps: number, w: number): Matrix =>
  x.map((a, i) =>
    x.map((b, j) => (Math.abs(i - j) > w && Math.abs(a - b) <= eps ? 1 : 0)),
  );

/** Lengths of maximal runs of ones along diagonals (excluding i = j) or columns. */
export function lines(R: Matrix, direction: "diagonal" | "vertical") {
  const n = R.length;
  const found: number[] = [];
  const walk = (cells: number[]) => {
    let run = 0;
    for (const c of [...cells, 0]) {
      if (c) run++;
      else {
        if (run) found.push(run);
        run = 0;
      }
    }
  };
  if (direction === "vertical")
    for (let j = 0; j < n; j++) walk(R.map((row) => row[j]));
  else
    for (let k = 1 - n; k < n; k++) {
      if (k === 0) continue;
      const cells = [];
      for (let i = 0; i < n; i++)
        if (i + k >= 0 && i + k < n) cells.push(R[i][i + k]);
      walk(cells);
    }
  return found;
}

export function measures(R: Matrix, w: number, lmin: number, vmin: number) {
  const n = R.length;
  let admissible = 0;
  for (let i = 0; i < n; i++)
    for (let j = 0; j < n; j++) if (Math.abs(i - j) > w) admissible++;
  const points = sum(R.map(sum));
  const diag = lines(R, "diagonal");
  const vert = lines(R, "vertical");
  const long = diag.filter((l) => l >= lmin);
  const tall = vert.filter((v) => v >= vmin);
  const counts = new Map<number, number>();
  for (const l of long) counts.set(l, (counts.get(l) ?? 0) + 1);
  const lmax = Math.max(0, ...diag);
  return {
    points,
    admissible,
    lmax,
    rr: admissible ? points / admissible : null,
    det: points ? sum(long) / points : null,
    lam: points ? sum(tall) / points : null,
    tt: tall.length ? sum(tall) / tall.length : null,
    entr: long.length
      ? 0 -
        sum(
          [...counts.values()].map(
            (c) => (c / long.length) * Math.log(c / long.length),
          ),
        )
      : null,
    div: lmax ? 1 / lmax : null,
  };
}

const series = "One normalised state component, oldest first";
const eps = param(
  "e",
  "ε",
  "Threshold",
  0.5,
  [0, 100, 0.1],
  "normalised units",
  "Largest distance counted as recurrence",
  "adds recurrence points",
);
const theiler = param(
  "w",
  "w",
  "Exclusion window",
  0,
  [0, 1000, 1],
  "steps",
  "Pairs closer in time than this are ignored",
  "removes trivial short-lag recurrence",
);
const lmin = param(
  "l",
  "ℓ_min",
  "Minimum diagonal length",
  2,
  [2, 100, 1],
  "points",
  "Shortest diagonal line counted",
  "lowers determinism and raises the bar for structure",
);
const vmin = param(
  "v",
  "v_min",
  "Minimum vertical length",
  2,
  [2, 100, 1],
  "points",
  "Shortest vertical line counted",
  "lowers laminarity",
);

/** x = 1,2,3,1,2,3,3,3: a repeated motif followed by a stuck state. */
const motif = [1, 2, 3, 1, 2, 3, 3, 3];
const base = { e: 0.5, w: 0, l: 2, v: 2 };

type Key = "rr" | "det" | "lam" | "tt" | "entr" | "div";
const rqa = (
  slug: string,
  title: string,
  key: Key,
  value: number,
  params = [eps, theiler, lmin, vmin],
) =>
  sequence(
    `geometry/${slug}`,
    title,
    series,
    params,
    (input, given) => {
      const p = { ...base, ...given };
      const m = measures(recurrence(input, p.e, p.w), p.w, p.l, p.v);
      return {
        value: m[key],
        vars: {
          "recurrence points": m.points,
          "admissible pairs": m.admissible,
          "longest diagonal": m.lmax,
        },
      };
    },
    {
      input: motif,
      params: Object.fromEntries(
        params.map((q) => [q.key, base[q.key as keyof typeof base]]),
      ),
      value,
    },
  );

const demoDistance = sequence(
  "geometry/distance-matrix",
  "Distance matrix of a short series",
  series,
  [],
  (input) => {
    const n = input.length;
    if (n < 2) return none("need two states");
    const rows = input.map((a) => show(input.map((b) => Math.abs(a - b))));
    const pairs = input.flatMap((a, i) =>
      input.slice(i + 1).map((b) => Math.abs(a - b)),
    );
    return {
      value: sum(pairs) / pairs.length,
      vars: Object.fromEntries(rows.map((r, i) => [`row ${i + 1}`, r])),
    };
  },
  { input: [1, 2, 4], value: 2 },
);

const demoMatrix = sequence(
  "geometry/recurrence-matrix",
  "Recurrence matrix",
  series,
  [eps, theiler],
  (input, p) => {
    if (input.length < 2) return none("need two states");
    const R = recurrence(input, p.e, p.w);
    return {
      value: sum(R.map(sum)),
      vars: Object.fromEntries(R.map((r, i) => [`row ${i + 1}`, r.join("")])),
    };
  },
  { input: motif, params: { e: 0.5, w: 0 }, value: 16 },
);

export const quantileThreshold = (x: number[], rate: number, w: number) => {
  const d = x
    .flatMap((a, i) =>
      x.map((b, j) => (Math.abs(i - j) > w ? Math.abs(a - b) : null)),
    )
    .filter((v): v is number => v !== null)
    .sort((a, b) => a - b);
  if (!d.length) return null;
  const k = Math.min(d.length, Math.max(1, Math.ceil(rate * d.length - 1e-9)));
  const e = d[k - 1];
  return { eps: e, achieved: d.filter((v) => v <= e).length / d.length };
};

const demoThreshold = sequence(
  "geometry/recurrence-threshold",
  "Adaptive threshold for a target recurrence rate",
  series,
  [
    param(
      "r",
      "r",
      "Target rate",
      0.2,
      [0.01, 1, 0.01],
      "fraction",
      "Requested share of recurrent pairs",
      "raises the threshold",
    ),
    theiler,
  ],
  (input, p) => {
    const t = quantileThreshold(input, p.r, p.w);
    if (!t) return none("no admissible pair");
    return { value: t.eps, vars: { "achieved rate": t.achieved } };
  },
  { input: motif, params: { r: 0.2, w: 0 }, value: 0 },
);

export const cross = (x: number[], y: number[], e: number): Matrix =>
  x.map((a) => y.map((b) => (Math.abs(a - b) <= e ? 1 : 0)));

const demoCross = sequence(
  "geometry/cross-recurrence",
  "Cross-recurrence rate",
  "Series x, then series y (equal lengths here)",
  [eps],
  (input, p) => {
    const s = parts(input, 2);
    if (!s) return none("need two series of equal length");
    const R = cross(s[0], s[1], p.e);
    const points = sum(R.map(sum));
    return {
      value: points / (s[0].length * s[1].length),
      vars: Object.fromEntries(R.map((r, i) => [`row ${i + 1}`, r.join("")])),
    };
  },
  { input: [1, 2, 3, 2, 3, 4], params: { e: 0.5 }, value: 2 / 9 },
);

const demoJoint = sequence(
  "geometry/joint-recurrence",
  "Joint recurrence rate",
  "Series x, then series y observed at the same times",
  [eps, theiler],
  (input, p) => {
    const s = parts(input, 2);
    if (!s || s[0].length < 2) return none("need two series of equal length");
    const a = recurrence(s[0], p.e, p.w);
    const b = recurrence(s[1], p.e, p.w);
    const J = a.map((r, i) => r.map((v, j) => v & b[i][j]));
    const m = measures(J, p.w, 2, 2);
    return {
      value: m.rr,
      vars: {
        "RR x": measures(a, p.w, 2, 2).rr,
        "RR y": measures(b, p.w, 2, 2).rr,
      },
    };
  },
  { input: [1, 2, 1, 2, 5, 6, 5, 6], params: { e: 0.5, w: 0 }, value: 1 / 3 },
);

export type Bar = { birth: number; death: number };

/** Finite bars of the sublevel-set filtration of a series (elder rule). */
export function sublevel(x: number[]): Bar[] {
  const parent = x.map(() => -1);
  const find = (i: number): number =>
    parent[i] === i ? i : (parent[i] = find(parent[i]));
  const bars: Bar[] = [];
  const order = x.map((_, i) => i).sort((a, b) => x[a] - x[b] || a - b);
  for (const i of order) {
    parent[i] = i;
    for (const j of [i - 1, i + 1]) {
      if (j < 0 || j >= x.length || parent[j] === -1) continue;
      let young = find(j);
      let old = find(i);
      if (young === old) continue;
      // The root of each component is its minimum; the higher one dies.
      if (x[young] < x[old] || (x[young] === x[old] && young < old))
        [young, old] = [old, young];
      if (x[i] > x[young]) bars.push({ birth: x[young], death: x[i] });
      parent[young] = old;
    }
  }
  return bars;
}

export const persistenceEntropy = (bars: Bar[]) => {
  const l = bars.map((b) => b.death - b.birth);
  const total = sum(l);
  return total > 0
    ? 0 - sum(l.map((v) => (v / total) * Math.log(v / total)))
    : null;
};

/** Bottleneck distance between two finite diagrams (small inputs only). */
export function bottleneck(a: Bar[], b: Bar[]): number {
  const half = (p: Bar) => (p.death - p.birth) / 2;
  const n = a.length + b.length;
  // Rows: points of a, then diagonal slots for b. Columns: b, then slots for a.
  const cost = Array.from({ length: n }, (_, i) =>
    Array.from({ length: n }, (_, j) => {
      if (i < a.length && j < b.length)
        return Math.max(
          Math.abs(a[i].birth - b[j].birth),
          Math.abs(a[i].death - b[j].death),
        );
      if (i < a.length) return half(a[i]);
      if (j < b.length) return half(b[j]);
      return 0;
    }),
  );
  const feasible = (limit: number) => {
    const owner = new Array<number>(n).fill(-1);
    const place = (i: number, seen: boolean[]): boolean =>
      cost[i].some((c, j) => {
        if (c > limit || seen[j]) return false;
        seen[j] = true;
        if (owner[j] === -1 || place(owner[j], seen)) {
          owner[j] = i;
          return true;
        }
        return false;
      });
    return cost.every((_, i) => place(i, new Array(n).fill(false)));
  };
  const candidates = [0, ...cost.flat()].sort((x, y) => x - y);
  return candidates.find(feasible) ?? 0;
}

const bars = (b: Bar[]) => b.map((p) => `(${p.birth}, ${p.death})`).join(" ");
const landscape = "Series values, oldest first";

const demoHomology = sequence(
  "geometry/persistent-homology",
  "Zero-dimensional sublevel-set persistence",
  landscape,
  [],
  (input) => {
    if (!input.length) return none();
    const b = sublevel(input);
    return {
      value: sum(b.map((p) => p.death - p.birth)),
      vars: { "finite bars": bars(b), count: b.length },
    };
  },
  { input: [1, 4, 2, 5, 3, 6], value: 4 },
);

const demoEntropy = sequence(
  "geometry/persistence-entropy",
  "Persistence entropy",
  landscape,
  [],
  (input) => {
    const b = sublevel(input);
    const e = persistenceEntropy(b);
    if (e === null) return none("no finite bar");
    return { value: e, vars: { "finite bars": bars(b) } };
  },
  { input: [1, 4, 2, 5, 3, 6], value: Math.log(2) },
);

const demoBottleneck = sequence(
  "geometry/topological-distance",
  "Bottleneck distance between two persistence diagrams",
  "Series x, then series y (equal lengths)",
  [],
  (input) => {
    const s = parts(input, 2);
    if (!s) return none("need two series of equal length");
    const a = sublevel(s[0]);
    const b = sublevel(s[1]);
    return {
      value: bottleneck(a, b),
      vars: { "bars x": bars(a), "bars y": bars(b) },
    };
  },
  { input: [1, 4, 2, 5, 1, 4, 3, 5], value: 1 },
);

export const recurrenceDemos = [
  demoDistance,
  demoMatrix,
  rqa("recurrence-rate", "Recurrence rate", "rr", 2 / 7, [eps, theiler]),
  rqa("determinism", "Determinism", "det", 0.625, [eps, theiler, lmin]),
  rqa("laminarity", "Laminarity", "lam", 0.4375, [eps, theiler, vmin]),
  rqa("trapping-time", "Trapping time", "tt", 7 / 3, [eps, theiler, vmin]),
  rqa(
    "diagonal-length-entropy",
    "Diagonal length entropy",
    "entr",
    Math.log(2),
    [eps, theiler, lmin],
  ),
  rqa("recurrence-divergence", "Divergence", "div", 1 / 3, [eps, theiler]),
  demoThreshold,
  demoCross,
  demoJoint,
  demoHomology,
  demoEntropy,
  demoBottleneck,
];
