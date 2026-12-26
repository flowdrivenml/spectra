// Pure logic of the engineering dashboard. It only reads the generated
// snapshot: nothing here can establish or change a review state.

export type ReviewState =
  | "unknown"
  | "unreviewed"
  | "in_review"
  | "partial"
  | "approved"
  | "changes_requested"
  | "stale"
  | "exempt"
  | "not_applicable";

export type Freshness = "current" | "stale" | "not_reviewed";

export type Review = {
  state: ReviewState;
  dimensions: Record<string, ReviewState>;
  reviewed_revision: string | null;
  freshness: Freshness;
};

export type HistoryEntry = {
  id: string;
  reviewer: string;
  outcome: string;
  role: string;
  date: string;
  reviewed_revision: string;
  dimensions: string[];
  evidence: string | null;
  pull_request: number | null;
  observations: string[];
  authenticated: boolean;
  problem: string | null;
};

export type Component = {
  id: string;
  name: string;
  parent: string | null;
  group: boolean;
  description: string;
  criticality: string;
  declared_criticality: string;
  escalations: string[];
  implementation: string;
  paths: string[];
  files: number;
  lines: number;
  tests: string[];
  test_files: number;
  specifications: string[];
  documentation: string[];
  dependencies: string[];
  dependents: string[];
  provenance: {
    origin: string;
    method: string;
    source_repository: string | null;
    source_revision: string | null;
    responsible: string | null;
    note: string | null;
  };
  automated_verification: { state: string; note: string | null };
  ai_review: { state: string; records: string[] };
  requirement: string;
  required_dimensions: string[];
  required_maintainers: string[];
  reviews: Record<string, Review>;
  overall: ReviewState;
  freshness: Freshness;
  completed_dimensions: string[];
  outstanding_dimensions: string[];
  history: HistoryEntry[];
  release: {
    maturity: string;
    eligible_for_stable: boolean;
    blockers: string[];
  };
  fingerprint: string | null;
  issues: number[];
  pull_requests: number[];
  limitations: string[];
};

export type Snapshot = {
  schema_version: number;
  generated_at: string | null;
  source: { revision: string | null; content_fingerprint: string };
  policy_version: string;
  mode: string;
  authentication: {
    mechanism: string;
    enrolled_keys: number;
    can_record_approval: boolean;
    note: string;
  };
  maintainers: { id: string; name: string; status: string }[];
  dimensions: { id: string; name: string; description: string }[];
  criticality_levels: {
    id: string;
    name: string;
    requirement: string;
    description: string;
  }[];
  components: Component[];
  unclassified: {
    path: string;
    executable: boolean;
    provisional_criticality: string;
  }[];
  excluded: { pattern: string; files: number; reason: string }[];
  metrics: {
    registered: number;
    groups: number;
    planned: number;
    implemented: number;
    partial: number;
    prototype: number;
    by_criticality: Record<string, number>;
    by_overall_state: Record<string, number>;
    automated_checks_in_ci: number;
    automated_tests_present: number;
    automated_results_recorded: number | null;
    reviewed_by: Record<string, number>;
    reviewed_by_all: number;
    critical_awaiting_review: number;
    awaiting_review: number;
    stale: number;
    ai_generated: number;
    ai_method_unknown: number;
    imported: number;
    unknown_provenance: number;
    exempt: number;
    unclassified: number;
  };
  warnings: string[];
};

/** A symbol and a word for every state, so colour is never the only cue. */
export const states: Record<ReviewState, [symbol: string, label: string]> = {
  approved: ["✔", "Approved"],
  unreviewed: ["○", "Pending"],
  in_review: ["…", "In review"],
  partial: ["◐", "Partial"],
  stale: ["↻", "Stale"],
  changes_requested: ["✖", "Changes requested"],
  exempt: ["–", "Exempt"],
  unknown: ["?", "Unknown"],
  not_applicable: ["·", "Not applicable"],
};

export const automated: Record<string, string> = {
  ci: "Runs in CI",
  tests_present: "Tests, not run in CI",
  none: "None",
  not_applicable: "Not applicable",
};

export const pending: ReviewState[] = [
  "unreviewed",
  "in_review",
  "partial",
  "stale",
  "changes_requested",
];

/** The components that are counted: groups only organize them. */
export const leaves = (all: Component[]) => all.filter((c) => !c.group);

export const area = (c: Component) => c.id.split(".")[0];

export type Filters = {
  search?: string;
  criticality?: string;
  implementation?: string;
  overall?: string;
  method?: string;
  origin?: string;
  area?: string;
  /** A maintainer id: only what still needs that person. */
  queue?: string;
};

export function needs(c: Component, maintainer: string) {
  const review = c.reviews[maintainer];
  return !!review && c.overall !== "approved" && pending.includes(review.state);
}

export function filter(all: Component[], f: Filters) {
  const words = (f.search ?? "").toLowerCase().split(/\s+/).filter(Boolean);
  return leaves(all)
    .filter((c) => {
      const text = [c.id, c.name, c.description, ...c.paths]
        .join(" ")
        .toLowerCase();
      return (
        words.every((w) => text.includes(w)) &&
        (!f.criticality || c.criticality === f.criticality) &&
        (!f.implementation || c.implementation === f.implementation) &&
        (!f.overall ||
          (f.overall === "pending"
            ? pending.includes(c.overall)
            : c.overall === f.overall)) &&
        (!f.method || c.provenance.method === f.method) &&
        (!f.origin || c.provenance.origin === f.origin) &&
        (!f.area || area(c) === f.area) &&
        (!f.queue || needs(c, f.queue))
      );
    })
    .sort(
      (a, b) =>
        a.criticality.localeCompare(b.criticality) || a.id.localeCompare(b.id),
    );
}

/** One dimension of one component across all maintainers. */
export function dimensionState(
  c: Component,
  dimension: string,
  maintainers: { id: string }[],
): ReviewState {
  if (!c.required_dimensions.includes(dimension)) return "not_applicable";
  const each = maintainers.map(
    (m) => c.reviews[m.id]?.dimensions[dimension] ?? "unreviewed",
  );
  if (each.includes("changes_requested")) return "changes_requested";
  if (c.requirement === "none") return "exempt";
  if (c.completed_dimensions.includes(dimension)) return "approved";
  if (each.includes("stale")) return "stale";
  if (each.includes("approved")) return "partial";
  return each.includes("in_review") ? "in_review" : "unreviewed";
}

/** Everything that transitively depends on a component (safe with cycles). */
export function downstream(all: Component[], id: string) {
  const byId = new Map(all.map((c) => [c.id, c]));
  const seen = new Set([id]);
  for (const next of seen)
    for (const d of byId.get(next)?.dependents ?? []) seen.add(d);
  seen.delete(id);
  return [...seen].sort();
}

/** A component, what it uses and what uses it, as a drawable neighbourhood. */
export function neighbourhood(all: Component[], id: string, limit = 5) {
  const byId = new Map(all.map((c) => [c.id, c]));
  const center = byId.get(id);
  if (!center) return undefined;
  const uses = center.dependencies.filter((d) => byId.has(d));
  const usedBy = center.dependents.filter((d) => byId.has(d));
  const shown = [...uses.slice(0, limit), id, ...usedBy.slice(0, limit)];
  const nodes = Object.fromEntries(
    shown.map((key) => {
      const c = byId.get(key)!;
      return [
        key,
        {
          label: c.name,
          tag: `${c.criticality} · ${states[c.overall][1]}`,
          summary: c.description,
        },
      ];
    }),
  );
  const edges: [string, string][] = [
    ...uses.slice(0, limit).map((d): [string, string] => [d, id]),
    ...usedBy.slice(0, limit).map((d): [string, string] => [id, d]),
  ];
  return {
    nodes,
    edges,
    hiddenUses: uses.slice(limit),
    hiddenUsedBy: usedBy.slice(limit),
  };
}

/** Counts of implementation states in each top-level area. */
export function progress(all: Component[]) {
  const rows = new Map<string, Record<string, number>>();
  for (const c of leaves(all)) {
    const row = rows.get(area(c)) ?? {
      planned: 0,
      prototype: 0,
      partial: 0,
      implemented: 0,
    };
    row[c.implementation]++;
    rows.set(area(c), row);
  }
  return [...rows].sort(([a], [b]) => a.localeCompare(b));
}

export function history(all: Component[]) {
  return leaves(all)
    .flatMap((c) => c.history.map((h) => ({ ...h, component: c.id })))
    .sort((a, b) => b.date.localeCompare(a.date) || a.id.localeCompare(b.id));
}

export const maintainerName = (m: { name: string; status: string }) =>
  m.status === "proposed" ? `${m.name} (proposed)` : m.name;

export const repositoryPath = (repository: string, path: string) =>
  `${repository}/blob/main/${path}`;
