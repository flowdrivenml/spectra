// The proposed configuration resolver and validator, driven only by
// data/configuration/schema.json. No file system access: the caller supplies
// a reader, so the same code serves tests and browser previews.
import { parse } from "smol-toml";
import schema from "../data/configuration/schema.json" with { type: "json" };

export type Layer = (typeof schema.layers)[number];
export type Value = string | number | boolean | Date | Value[];
export type Origin = { value: Value; layer: Layer; source: string };
/** `anywhere`: the condition holds if any instance of a named table meets it. */
export type Condition =
  | { field: string; in?: Value[]; present?: boolean; anywhere?: boolean }
  | { any: Condition[] };
export type Field = {
  id: string;
  label: string;
  type: string;
  description: string;
  effect: string;
  change: keyof typeof schema.change_classes;
  doc: string;
  required: boolean;
  optimizable: boolean;
  unit?: string;
  default?: Value;
  values?: Value[];
  min?: number;
  max?: number;
  exclusive_min?: number;
  pattern?: string;
  ref?: string;
  available_when?: Condition[];
  search?: { scale?: string; min?: number; max?: number; values?: string[] };
};
export const fields = schema.fields as unknown as Field[];
export const rules = schema.rules as unknown as {
  id: string;
  when: Condition[];
  require: Condition[];
  message: string;
}[];

export type Source = {
  /** Text of a file, by path relative to the project root. */
  read: (path: string) => string;
  project?: string;
  profile?: string;
  pipeline?: string;
  /** `key=value` with a TOML value, as given on an invocation. */
  overrides?: string[];
};
export type Resolution = {
  /** Explicitly configured keys, with the layer and file that won. */
  explicit: Map<string, Origin>;
  /** Explicit values plus the defaults that apply. */
  effective: Map<string, Origin>;
  errors: string[];
};

type Table = Record<string, unknown>;
const isTable = (v: unknown): v is Table =>
  typeof v === "object" &&
  v !== null &&
  !Array.isArray(v) &&
  !(v instanceof Date);

export const parseToml = (text: string) =>
  parse(text, { integersAsBigInt: true }) as Table;

function leaves(table: Table, prefix = ""): [string, unknown][] {
  return Object.entries(table).flatMap(([key, value]) =>
    isTable(value)
      ? leaves(value, prefix + key + ".")
      : [[prefix + key, value] as [string, unknown]],
  );
}

const match = (id: string, key: string) => {
  const a = id.split(".");
  const b = key.split(".");
  return a.length === b.length && a.every((s, i) => s === "*" || s === b[i]);
};
export const fieldFor = (key: string) => fields.find((f) => match(f.id, key));

/** Type and range check of one value. Integers arrive from TOML as bigint. */
function check(field: Field, raw: unknown): string | undefined {
  const text = typeof raw === "string";
  const number = typeof raw === "number" || typeof raw === "bigint";
  const ok = {
    string: text && raw !== "",
    path: text && raw !== "",
    ref: text,
    enum: text,
    decimal: text && /^\d+(\.\d+)?$/.test(raw as string),
    duration: text && /^[1-9]\d*(ns|us|ms|s|m|h|d)$/.test(raw as string),
    integer: typeof raw === "bigint",
    number: number && Number.isFinite(Number(raw)),
    boolean: typeof raw === "boolean",
    datetime: raw instanceof Date,
    list: Array.isArray(raw) && raw.length > 0,
  }[field.type];
  if (!ok) return `expected ${field.type}`;
  const items = Array.isArray(raw) ? raw : [raw];
  if (Array.isArray(raw)) {
    if (!items.every((v) => typeof v === "string")) return "expected strings";
    if (new Set(items).size !== items.length) return "repeated entry";
  }
  if (field.values) {
    const plain = items.map((v) => (typeof v === "bigint" ? Number(v) : v));
    if (!plain.every((v) => field.values!.includes(v as Value)))
      return `expected one of ${field.values.join(", ")}`;
  }
  if (field.pattern && !new RegExp(field.pattern).test(raw as string))
    return `must match ${field.pattern}`;
  const n = Number(raw);
  if (field.min !== undefined && n < field.min)
    return `must be at least ${field.min}`;
  if (field.max !== undefined && n > field.max)
    return `must be at most ${field.max}`;
  if (field.exclusive_min !== undefined && !(n > field.exclusive_min))
    return `must be greater than ${field.exclusive_min}`;
}

const plain = (v: unknown): Value =>
  typeof v === "bigint"
    ? Number(v)
    : Array.isArray(v)
      ? v.map(plain)
      : (v as Value);

/** One layer: a file and its includes, whose keys must not overlap. */
function load(
  source: Source,
  layer: Layer,
  path: string,
  errors: string[],
  into = new Map<string, Origin>(),
  open: string[] = [],
) {
  const links: { profile?: string; pipeline?: string } = {};
  if (open.includes(path)) {
    errors.push(`${path}: include cycle`);
    return { values: into, links };
  }
  let document: Table;
  try {
    document = parseToml(source.read(path));
  } catch (error) {
    errors.push(`${path}: ${(error as Error).message}`);
    return { values: into, links };
  }
  const { schema_version, include, profile, pipeline, ...body } = document;
  if (Number(schema_version) !== schema.schema_version)
    errors.push(`${path}: schema_version must be ${schema.schema_version}`);
  for (const [name, value] of Object.entries({ profile, pipeline })) {
    if (value === undefined) continue;
    if (layer !== "project" || open.length || typeof value !== "string")
      errors.push(`${path}: ${name} is allowed only in the project file`);
    else links[name as "profile" | "pipeline"] = value;
  }
  for (const [key, value] of leaves(body)) {
    const previous = into.get(key);
    if (previous)
      errors.push(`${key}: set by both ${previous.source} and ${path}`);
    else into.set(key, { value: value as Value, layer, source: path });
  }
  for (const child of (include as string[] | undefined) ?? [])
    load(source, layer, child, errors, into, [...open, path]);
  return { values: into, links };
}

export function resolve(source: Source): Resolution {
  const errors: string[] = [];
  const project = load(
    source,
    "project",
    source.project ?? "spectra.toml",
    errors,
  );
  const profile = source.profile ?? project.links.profile;
  const pipeline = source.pipeline ?? project.links.pipeline;
  const overrides = new Map<string, Origin>();
  for (const text of source.overrides ?? []) {
    try {
      for (const [key, value] of leaves(parseToml(text)))
        overrides.set(key, {
          value: value as Value,
          layer: "override",
          source: text,
        });
    } catch {
      errors.push(`override ${text}: not a TOML key and value`);
    }
  }
  const under = profile
    ? load(source, "profile", profile, errors).values
    : new Map<string, Origin>();
  for (const key of under.keys())
    if (schema.profile_forbidden.includes(key.split(".")[0]))
      errors.push(`${key}: a profile cannot set this`);
  const over = pipeline
    ? load(source, "pipeline", pipeline, errors).values
    : new Map<string, Origin>();

  // Later layers replace earlier ones key by key; lists are replaced whole.
  const explicit = new Map([
    ...under,
    ...project.values,
    ...over,
    ...overrides,
  ]);

  for (const [key, origin] of explicit) {
    const field = fieldFor(key);
    if (!field) {
      errors.push(`${key}: unknown field (${origin.source})`);
      explicit.delete(key);
      continue;
    }
    const problem = check(field, origin.value);
    if (problem) errors.push(`${key}: ${problem} (${origin.source})`);
    explicit.set(key, { ...origin, value: plain(origin.value) });
  }

  // Instance names of the named tables under a prefix, such as
  // sampling.<name> or visualization.layers.<name>.
  const names = (prefix: string) => [
    ...new Set(
      [...explicit.keys()]
        .filter((k) => k.startsWith(prefix + "."))
        .map((k) => k.slice(prefix.length + 1).split(".")[0]),
    ),
  ];
  const table = (id: string) => id.slice(0, id.indexOf(".*"));
  const nameIn = (id: string, key: string) =>
    key.split(".")[id.split(".").indexOf("*")];
  const bind = (id: string, name?: string) =>
    name ? id.replace("*", name) : id;

  const value = (key: string): Value | undefined => {
    const set = explicit.get(key);
    if (set) return set.value;
    const field = fieldFor(key);
    if (field?.default === undefined) return;
    const name = field.id.includes("*") ? nameIn(field.id, key) : undefined;
    return available(field, name) ? field.default : undefined;
  };
  const holds = (c: Condition, name?: string): boolean => {
    if ("any" in c) return c.any.some((x) => holds(x, name));
    const test = (key: string) => {
      const v = value(key);
      return c.in ? v !== undefined && c.in.includes(v) : v !== undefined;
    };
    return c.anywhere
      ? names(table(c.field)).some((n) => test(bind(c.field, n)))
      : test(bind(c.field, name));
  };
  const available = (field: Field, name?: string) =>
    (field.available_when ?? []).every((c) => holds(c, name));

  const effective = new Map<string, Origin>();
  for (const field of fields) {
    // Checked per file while loading.
    if (field.id === "schema_version") continue;
    const section = schema.sections.find(
      (s) => s.id === field.id.split(".")[0],
    );
    // Stream tables replace the single input and instrument sections.
    const replaced =
      section !== undefined &&
      "replaced_by" in section &&
      names(section.replaced_by as string).length > 0;
    if (replaced && explicit.has(field.id))
      errors.push(`${field.id}: not used when stream tables exist`);
    const instances = field.id.includes("*")
      ? names(table(field.id))
      : [undefined];
    for (const name of instances) {
      const key = bind(field.id, name);
      const set = explicit.get(key);
      if (!available(field, name)) {
        if (set)
          errors.push(
            `${key}: does not apply with the current selection (${set.source})`,
          );
        continue;
      }
      if (set) effective.set(key, set);
      else if (field.default !== undefined)
        effective.set(key, {
          value: field.default,
          layer: "default",
          source: "schema",
        });
      else if (
        field.required &&
        !replaced &&
        (!section || section.required || names(section.id).length || name)
      )
        errors.push(`${key}: required`);
      if (field.ref && set)
        for (const target of [set.value].flat())
          if (!names(field.ref).includes(String(target)))
            errors.push(`${key}: no ${field.ref} table named ${target}`);
    }
  }

  for (const rule of rules) {
    const wildcard = [...rule.when, ...rule.require]
      .map((c) => ("field" in c ? c.field : ""))
      .find((id) => id.includes("*"));
    const instances = wildcard ? names(table(wildcard)) : [undefined];
    for (const name of instances)
      if (
        rule.when.every((c) => holds(c, name)) &&
        !rule.require.every((c) => holds(c, name))
      )
        errors.push(
          `${name ? bind(wildcard!, name) + ": " : ""}${rule.message} [${rule.id}]`,
        );
  }

  // A fixed-point scale must hold the instrument quantum exactly.
  for (const [quantum, kind] of [
    ["instrument.tick_size", "price"],
    ["instrument.lot_size", "quantity"],
    ...names("stream").flatMap((n) => [
      [`stream.${n}.tick_size`, "price"],
      [`stream.${n}.lot_size`, "quantity"],
    ]),
  ]) {
    const scale = value(`representation.${kind}_scale`);
    const places = String(value(quantum) ?? "").split(".")[1] ?? "";
    if (typeof scale === "number" && places.replace(/0+$/, "").length > scale)
      errors.push(
        `representation.${kind}_scale: cannot represent ${quantum} exactly`,
      );
  }

  for (const id of (value("optimization.parameters") as string[]) ?? [])
    if (!fields.some((f) => f.optimizable && (f.id === id || match(f.id, id))))
      errors.push(`optimization.parameters: ${id} is not optimizable`);

  return { explicit, effective, errors };
}
