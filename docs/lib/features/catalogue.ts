// Pure catalogue logic, shared by the build, the browser and the tests. The
// only source of truth is the frontmatter of the feature pages.

export const inputKinds = [
  "trades",
  "quotes",
  "l2",
  "bars",
  "liquidations",
  "funding",
  "open-interest",
  "options",
  "multi-venue",
  "features",
] as const;

/** Allowed values of the closed frontmatter fields. */
export const allowed = {
  kind: ["feature", "operator", "method"],
  output: ["scalar", "vector", "field", "series", "event"],
  incremental: ["yes", "delayed", "no"],
  provenance: [
    "established-math",
    "established-indicator",
    "adaptation",
    "spectra-research",
    "legacy",
    "finthesis",
    "toxicflow",
    "new-extension",
  ],
  fitted: ["yes", "no"],
  implementation: ["none", "demonstration", "finthesis", "toxicflow", "legacy"],
} as const;

export type Entry = {
  /** "<family>/<slug>" */
  id: string;
  title: string;
  description: string;
  family: string;
  kind: string;
  inputs: string[];
  operators: string[];
  depends: string[];
  output: string;
  incremental: string;
  time: string;
  memory: string;
  clock: string;
  provenance: string;
  review: string;
  fitted: string;
  implementation: string;
  aliases: string[];
  /** KaTeX source on the server; rendered MathML once handed to the client. */
  preview: string;
};

const list = (value: string | undefined, separator = ",") =>
  (value ?? "")
    .split(separator)
    .map((v) => v.trim())
    .filter((v) => v && v !== "none");

/** Null for pages that do not declare a `kind`: they are not catalogue entries. */
export function entry(
  id: string,
  title: string,
  meta: Record<string, string>,
): Entry | null {
  if (!meta.kind) return null;
  return {
    id,
    title,
    description: meta.description ?? "",
    family: id.split("/")[0],
    kind: meta.kind,
    inputs: list(meta.inputs),
    operators: list(meta.operators),
    depends: list(meta.depends),
    output: meta.output ?? "",
    incremental: meta.incremental ?? "",
    time: meta.time ?? "",
    memory: meta.memory ?? "",
    clock: meta.clock ?? "",
    provenance: meta.provenance ?? "",
    review: meta.review ?? "unreviewed",
    fitted: meta.fitted ?? "",
    implementation: meta.implementation ?? "none",
    aliases: list(meta.aliases, ";"),
    preview: meta.preview ?? "",
  };
}

export type Index = Map<string, Entry>;
export const index = (entries: Entry[]): Index =>
  new Map(entries.map((e) => [e.id, e]));

/** Every feature reached through `depends`, excluding the starting one. Cycle safe. */
export function closure(all: Index, id: string): string[] {
  const seen = new Set<string>();
  const visit = (from: string) => {
    for (const next of all.get(from)?.depends ?? [])
      if (!seen.has(next)) {
        seen.add(next);
        visit(next);
      }
  };
  visit(id);
  seen.delete(id);
  return [...seen];
}

/** Raw streams needed, following dependencies. "features" is not a stream. */
export function requiredInputs(all: Index, id: string): string[] {
  const needed = new Set<string>();
  for (const at of [id, ...closure(all, id)])
    for (const input of all.get(at)?.inputs ?? [])
      if (input !== "features") needed.add(input);
  return [...needed];
}

/** Trades also give bars; an L2 book also gives the best quotes. */
export function provided(streams: string[]) {
  const have = new Set(streams);
  if (have.has("trades")) have.add("bars");
  if (have.has("l2")) have.add("quotes");
  return have;
}

/** False when no raw stream can be established from the metadata. */
export function computable(all: Index, id: string, streams: string[]) {
  const needed = requiredInputs(all, id);
  const have = provided(streams);
  return needed.length > 0 && needed.every((input) => have.has(input));
}

export function complexity(text: string) {
  const start = text.indexOf("O(");
  if (start < 0) return "not stated";
  let depth = 0;
  let end = start + 1;
  for (; end < text.length; end++) {
    if (text[end] === "(") depth++;
    if (text[end] === ")" && --depth === 0) break;
  }
  const inner = text.slice(start + 2, end).trim();
  if (inner === "1") return "constant";
  if (/\^|²|³/.test(inner)) return "superlinear";
  if (/log/i.test(inner))
    return /^\\?log/i.test(inner) ? "logarithmic" : "log-linear";
  return "grows with a size";
}

export function clockDomain(clock: string) {
  if (!clock) return "not stated";
  if (/\b(bar|bars|bucket|interval|window close|session)\b/i.test(clock))
    return "bar, bucket or interval";
  const book = /\b(book|quote|quotes|l2|depth|snapshot)\b/i.test(clock);
  const trade = /\b(trade|trades|execution|executions|fill)\b/i.test(clock);
  if (book && trade) return "trades and book";
  if (book) return "book or quote updates";
  if (trade) return "trades";
  if (/\bevents?\b/i.test(clock)) return "any event";
  if (/\b(time|timer|second|seconds)\b/i.test(clock)) return "wall time";
  return "other";
}

export type Filters = {
  text: string;
  /** Empty string means any. */
  family: string;
  kind: string;
  /** Needs this stream, directly or through dependencies. */
  requires: string;
  /** When non-empty: computable from these streams alone. */
  available: string[];
  operator: string;
  /** Feature id: has it in its dependency closure. */
  dependsOn: string;
  time: string;
  memory: string;
  output: string;
  incremental: string;
  clock: string;
  provenance: string;
  implementation: string;
  review: string;
  fitted: string;
};

export const noFilters: Filters = {
  text: "",
  family: "",
  kind: "",
  requires: "",
  available: [],
  operator: "",
  dependsOn: "",
  time: "",
  memory: "",
  output: "",
  incremental: "",
  clock: "",
  provenance: "",
  implementation: "",
  review: "",
  fitted: "",
};

export function filter(all: Index, f: Filters): Entry[] {
  const terms = f.text.toLowerCase().split(/\s+/).filter(Boolean);
  const exact = [
    "family",
    "kind",
    "output",
    "incremental",
    "provenance",
    "implementation",
    "review",
    "fitted",
  ] as const;
  return [...all.values()].filter((e) => {
    const text = [e.id, e.title, e.description, ...e.aliases]
      .join(" ")
      .toLowerCase();
    return (
      terms.every((t) => text.includes(t)) &&
      exact.every((key) => !f[key] || e[key] === f[key]) &&
      (!f.requires || requiredInputs(all, e.id).includes(f.requires)) &&
      (!f.available.length || computable(all, e.id, f.available)) &&
      (!f.operator || e.operators.includes(f.operator)) &&
      (!f.dependsOn || closure(all, e.id).includes(f.dependsOn)) &&
      (!f.time || complexity(e.time) === f.time) &&
      (!f.memory || complexity(e.memory) === f.memory) &&
      (!f.clock || clockDomain(e.clock) === f.clock)
    );
  });
}

/** Reverse edges: key → ids of the entries that list it. */
export function users(all: Index, field: "operators" | "depends") {
  const map = new Map<string, string[]>();
  for (const e of all.values())
    for (const key of e[field]) map.set(key, [...(map.get(key) ?? []), e.id]);
  return map;
}
