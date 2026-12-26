// Pure logic of the optimization pages: space counting, constraints, Pareto
// dominance, preference scoring and validation of imported result files.

export type Value = string | number | boolean;
export type Config = Record<string, Value>;

export interface Parameter {
  name: string;
  values: readonly Value[];
  /** A conditional parameter exists only while this holds. */
  active?: (config: Config) => boolean;
}
export interface Constraint {
  id: string;
  ok: (config: Config) => boolean;
}
export interface SpaceCount {
  /** Size of the Cartesian product of all value lists. */
  product: number;
  /** Tuples that differ only in inactive parameters, beyond the first. */
  duplicates: number;
  /** Distinct configurations rejected, by the first constraint that fails. */
  rejected: Record<string, number>;
  valid: number;
}

export const MAX_ENUMERATION = 2_000_000;

export const cardinality = (parameters: readonly Parameter[]) =>
  parameters.reduce((n, p) => n * p.values.length, 1);

/**
 * Enumerate the product once. `active` may read only unconditional parameters.
 * A tuple is counted once per distinct configuration: inactive parameters must
 * sit at their first value, and are then removed before constraints run.
 */
export function countSpace(
  parameters: readonly Parameter[],
  constraints: readonly Constraint[] = [],
): SpaceCount {
  const product = cardinality(parameters);
  if (product > MAX_ENUMERATION) throw Error("Space too large to enumerate");
  const rejected: Record<string, number> = Object.fromEntries(
    constraints.map((c) => [c.id, 0]),
  );
  let duplicates = 0;
  let valid = 0;
  const index = parameters.map(() => 0);
  for (let n = 0; n < product; n++) {
    const config: Config = {};
    parameters.forEach((p, i) => (config[p.name] = p.values[index[i]]));
    let duplicate = false;
    const inactive = parameters.filter((p, i) => {
      const off = p.active !== undefined && !p.active(config);
      if (off && index[i] > 0) duplicate = true;
      return off;
    });
    if (duplicate) duplicates++;
    else {
      for (const p of inactive) delete config[p.name];
      const broken = constraints.find((c) => !c.ok(config));
      if (broken) rejected[broken.id]++;
      else valid++;
    }
    for (let i = parameters.length - 1; i >= 0; i--) {
      if (++index[i] < parameters[i].values.length) break;
      index[i] = 0;
    }
  }
  return { product, duplicates, rejected, valid };
}

export const objectives = {
  throughput: {
    label: "Throughput",
    unit: "M events/s",
    scale: 1e-6,
    goal: "max",
  },
  p99_us: { label: "p99 latency", unit: "µs", scale: 1, goal: "min" },
  memory_mib: { label: "Peak memory", unit: "MiB", scale: 1, goal: "min" },
  core_seconds: {
    label: "CPU cost",
    unit: "core-s per M events",
    scale: 1,
    goal: "min",
  },
} as const;
export type Objective = keyof typeof objectives;
export const objectiveKeys = Object.keys(objectives) as Objective[];
export type Metrics = Record<Objective, number>;

export const statusNames = [
  "ok",
  "invalid",
  "failed",
  "timeout",
  "oom",
  "pruned",
] as const;
export type TrialStatus = (typeof statusNames)[number];

export interface Result {
  id: string;
  status: TrialStatus;
  reason?: string;
  config: Config;
  /** Present exactly when the status is ok: nothing else can be ranked. */
  metrics?: Metrics;
  /** Wall time per event by pipeline stage, in nanoseconds. */
  stages?: Record<string, number>;
}
export interface Dataset {
  title: string;
  workload: string;
  hardware: string;
  results: Result[];
}
export type Ranked = Result & { metrics: Metrics };

export const eligible = (results: readonly Result[]) =>
  results.filter((r): r is Ranked => r.status === "ok" && !!r.metrics);

/** Lower is better on every axis. */
const cost = (m: Metrics, key: Objective) =>
  objectives[key].goal === "max" ? -m[key] : m[key];

export function dominates(
  a: Metrics,
  b: Metrics,
  keys: readonly Objective[],
): boolean {
  let better = false;
  for (const key of keys) {
    if (cost(a, key) > cost(b, key)) return false;
    if (cost(a, key) < cost(b, key)) better = true;
  }
  return better;
}

export function paretoFront<T extends Ranked>(
  results: readonly T[],
  keys: readonly Objective[],
): T[] {
  return results.filter(
    (b) => !results.some((a) => dominates(a.metrics, b.metrics, keys)),
  );
}

export interface Limits {
  memory_mib?: number;
  p99_us?: number;
}
export const feasible = <T extends Ranked>(
  results: readonly T[],
  limits: Limits,
) =>
  results.filter(
    (r) =>
      r.metrics.memory_mib <= (limits.memory_mib ?? Infinity) &&
      r.metrics.p99_us <= (limits.p99_us ?? Infinity),
  );

export const best = <T extends Ranked>(
  results: readonly T[],
  key: Objective,
): T | undefined =>
  results.reduce<T | undefined>(
    (a, b) => (!a || cost(b.metrics, key) < cost(a.metrics, key) ? b : a),
    undefined,
  );

export type Weights = Partial<Record<Objective, number>>;

/**
 * Weighted log-ratio to the best value present on each objective: 0 is the
 * (usually unattainable) ideal point. Independent of units.
 */
export function preferred<T extends Ranked>(
  results: readonly T[],
  weights: Weights,
): T | undefined {
  const keys = objectiveKeys.filter((k) => (weights[k] ?? 0) > 0);
  const ideal = Object.fromEntries(
    keys.map((k) => [k, best(results, k)?.metrics[k] ?? 1]),
  ) as Metrics;
  const score = (m: Metrics) =>
    keys.reduce(
      (sum, k) => sum + weights[k]! * Math.abs(Math.log(m[k] / ideal[k])),
      0,
    );
  return results.reduce<T | undefined>(
    (a, b) => (!a || score(b.metrics) < score(a.metrics) ? b : a),
    undefined,
  );
}

/** Best eligible value seen after each trial; null until one exists. */
export function bestSoFar(results: readonly Result[], key: Objective) {
  let value: number | null = null;
  return results.map((r) => {
    if (r.status === "ok" && r.metrics) {
      const next = r.metrics[key];
      const max = objectives[key].goal === "max";
      if (value === null || (max ? next > value : next < value)) value = next;
    }
    return value;
  });
}

/* Import of result files. Everything is checked and copied into new objects. */

export const SCHEMA = "spectra-benchmark/0";
export const limits = {
  bytes: 1_000_000,
  results: 2000,
  text: 200,
  keys: 32,
} as const;

const forbidden = new Set(["__proto__", "constructor", "prototype"]);

function object(value: unknown, where: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value))
    throw Error(where + " must be an object");
  return value as Record<string, unknown>;
}
function fields(
  value: unknown,
  where: string,
  allowed: readonly string[],
): Record<string, unknown> {
  const record = object(value, where);
  const extra = Object.keys(record).find((k) => !allowed.includes(k));
  if (extra !== undefined)
    throw Error(where + " has an unknown field: " + extra.slice(0, 40));
  return record;
}
function text(value: unknown, where: string): string {
  if (typeof value !== "string" || !value || value.length > limits.text)
    throw Error(where + " must be a string of 1 to 200 characters");
  return value;
}
function number(value: unknown, where: string): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0)
    throw Error(where + " must be a finite number above zero");
  return value;
}
function map<T>(
  value: unknown,
  where: string,
  item: (value: unknown, where: string) => T,
): Record<string, T> {
  const entries = Object.entries(object(value, where));
  if (entries.length > limits.keys) throw Error(where + " has too many keys");
  return Object.fromEntries(
    entries.map(([key, v]) => {
      if (forbidden.has(key) || key.length > 60)
        throw Error(where + " has a forbidden key");
      return [key, item(v, where + "." + key)];
    }),
  );
}
function scalar(value: unknown, where: string): Value {
  if (typeof value === "boolean") return value;
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string") return text(value, where);
  throw Error(where + " must be a string, finite number or boolean");
}

export function parseImport(source: string): Dataset {
  if (new TextEncoder().encode(source).length > limits.bytes)
    throw Error("The file exceeds the 1 MB limit");
  let json: unknown;
  try {
    json = JSON.parse(source);
  } catch {
    throw Error("The file is not valid JSON");
  }
  const root = fields(json, "file", [
    "schema",
    "title",
    "workload",
    "hardware",
    "results",
  ]);
  if (root.schema !== SCHEMA) throw Error('schema must be "' + SCHEMA + '"');
  const list = root.results;
  if (!Array.isArray(list) || !list.length || list.length > limits.results)
    throw Error("results must be an array of 1 to 2000 entries");
  const ids = new Set<string>();
  const results = list.map((entry, i): Result => {
    const where = "results[" + i + "]";
    const r = fields(entry, where, [
      "id",
      "status",
      "reason",
      "config",
      "metrics",
      "stages",
    ]);
    const id = text(r.id, where + ".id");
    if (ids.has(id)) throw Error(where + ".id is repeated");
    ids.add(id);
    const status = statusNames.find((s) => s === r.status);
    if (!status) throw Error(where + ".status is not a known status");
    const result: Result = {
      id,
      status,
      config: map(r.config, where + ".config", scalar),
    };
    if (status === "ok") {
      const m = fields(r.metrics, where + ".metrics", objectiveKeys);
      result.metrics = Object.fromEntries(
        objectiveKeys.map((k) => [k, number(m[k], where + ".metrics." + k)]),
      ) as Metrics;
      if (r.stages !== undefined)
        result.stages = map(r.stages, where + ".stages", number);
    } else {
      if (r.metrics !== undefined || r.stages !== undefined)
        throw Error(where + " is not ok, so it must carry no measurements");
      result.reason = text(r.reason, where + ".reason");
    }
    return result;
  });
  return {
    title: text(root.title, "title"),
    workload: text(root.workload, "workload"),
    hardware: text(root.hardware, "hardware"),
    results,
  };
}

export const exportDataset = (data: Dataset) =>
  JSON.stringify({ schema: SCHEMA, ...data }, null, 1);
