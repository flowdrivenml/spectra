// Pure logic of the component inventory views. It reads the generated
// inventory, which is built from the repository only.

export type Component = {
  id: string;
  name: string;
  description: string;
  criticality: string;
  implementation: string;
  paths: string[];
  files: number;
  lines: number;
  tests: string[];
  testFiles: number;
  specifications: string[];
  documentation: string[];
  dependencies: string[];
  dependents: string[];
  method: string;
  checks: string;
  checksNote: string;
  limitations: string[];
};

export type Inventory = {
  revision: string | null;
  date: string | null;
  components: Component[];
  metrics: {
    registered: number;
    planned: number;
    prototype: number;
    partial: number;
    implemented: number;
    checkedInCi: number;
    testsNotInCi: number;
    withoutTests: number;
    documented: number;
    unclassified: number;
  };
};

export const checks: Record<string, string> = {
  ci: "Runs in CI",
  tests_present: "Tests, not run in CI",
  none: "None",
};

export const area = (c: Component) => c.id.split(".")[0];

export type Filters = {
  search?: string;
  criticality?: string;
  implementation?: string;
  checks?: string;
  area?: string;
};

export function filter(all: Component[], f: Filters) {
  const words = (f.search ?? "").toLowerCase().split(/\s+/).filter(Boolean);
  return all
    .filter((c) => {
      const text = [c.id, c.name, c.description, ...c.paths]
        .join(" ")
        .toLowerCase();
      return (
        words.every((w) => text.includes(w)) &&
        (!f.criticality || c.criticality === f.criticality) &&
        (!f.implementation || c.implementation === f.implementation) &&
        (!f.checks || c.checks === f.checks) &&
        (!f.area || area(c) === f.area)
      );
    })
    .sort(
      (a, b) =>
        a.criticality.localeCompare(b.criticality) || a.id.localeCompare(b.id),
    );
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
          tag: `${c.criticality} · ${c.implementation}`,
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

/** Counts of implementation states in each area. */
export function progress(all: Component[]) {
  const rows = new Map<string, Record<string, number>>();
  for (const c of all) {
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

export const repositoryPath = (repository: string, path: string) =>
  `${repository}/blob/main/${path}`;
