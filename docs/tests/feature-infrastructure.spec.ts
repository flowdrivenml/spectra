import { expect, test } from "@playwright/test";
import { readFileSync, readdirSync } from "node:fs";
import {
  allowed,
  clockDomain,
  closure,
  complexity,
  computable,
  entry,
  filter,
  index,
  inputKinds,
  noFilters,
  requiredInputs,
  users,
  type Entry,
} from "../lib/features/catalogue";
import { demos } from "../lib/features/demos";

const files = readdirSync("content/features", {
  recursive: true,
  encoding: "utf8",
}).filter((f) => f.endsWith(".mdx"));
const text = (file: string) => readFileSync("content/features/" + file, "utf8");
const meta = (source: string) =>
  Object.fromEntries(
    [
      ...(source.match(/^---\n([\s\S]*?)\n---\n/)?.[1] ?? "").matchAll(
        /^([\w-]+):(.*)$/gm,
      ),
    ].map((m) => [m[1], m[2].trim()]),
  );
const pageIds = new Set(files.map((f) => f.replace(/\.mdx$/, "")));
// Demonstrations also appear on the multi-venue pages, under their full path.
const demoPages = [
  ...files.map((f) => ["content/features/" + f, f.replace(/\.mdx$/, "")]),
  ...readdirSync("content/multi-venue", { recursive: true, encoding: "utf8" })
    .filter((f) => f.endsWith(".mdx"))
    .map((f) => [
      "content/multi-venue/" + f,
      "multi-venue/" + f.replace(/\.mdx$/, ""),
    ]),
];
const demoPageIds = new Set(demoPages.map(([, id]) => id));
const usage = demoPages.flatMap(([path, page]) =>
  [...readFileSync(path, "utf8").matchAll(/<FeatureDemo\s+id="([^"]+)"/g)].map(
    (m) => ({ page, id: m[1] }),
  ),
);

test("demo ids are unique and belong to an existing page", () => {
  const ids = demos.map((d) => d.id);
  expect(ids.filter((id, i) => ids.indexOf(id) !== i)).toEqual([]);
  expect(ids.filter((id) => !demoPageIds.has(id))).toEqual([]);
});

test("every embedded demo exists and every demo is embedded", () => {
  const ids = new Set(demos.map((d) => d.id));
  expect(usage.filter((u) => !ids.has(u.id))).toEqual([]);
  const embedded = new Set(usage.map((u) => u.id));
  expect([...ids].filter((id) => !embedded.has(id))).toEqual([]);
});

test("demo parameters have usable ranges", () => {
  for (const d of demos)
    for (const p of d.params) {
      const where = `${d.id} ${p.key}`;
      expect(p.min, where).toBeLessThanOrEqual(p.default);
      expect(p.default, where).toBeLessThanOrEqual(p.max);
      expect(p.step, where).toBeGreaterThan(0);
    }
});

test("page metadata uses the declared vocabulary and resolves", () => {
  const problems: string[] = [];
  for (const file of files) {
    const m = meta(text(file));
    if (!m.kind) continue;
    for (const [key, values] of Object.entries(allowed))
      if (!(values as readonly string[]).includes(m[key]))
        problems.push(`${file}: ${key} = ${m[key]}`);
    const e = entry(file.replace(/\.mdx$/, ""), "t", m)!;
    for (const input of e.inputs)
      if (!(inputKinds as readonly string[]).includes(input))
        problems.push(`${file}: input ${input}`);
    for (const id of e.depends)
      if (!pageIds.has(id)) problems.push(`${file}: depends on ${id}`);
    for (const o of e.operators)
      if (!pageIds.has("operators/" + o))
        problems.push(`${file}: operator ${o}`);
  }
  expect(problems).toEqual([]);
});

const make = (id: string, more: Record<string, string>): Entry =>
  entry(id, id, { kind: "feature", ...more })!;
const all = index([
  make("a/base", { inputs: "trades", operators: "ewma", aliases: "Old; Name" }),
  make("a/book", { inputs: "l2, features", depends: "a/base", fitted: "yes" }),
  make("b/top", { inputs: "features", depends: "a/book" }),
  make("b/loop", { inputs: "features", depends: "b/loop" }),
]);

test("dependencies are followed, and cycles terminate", () => {
  expect(entry("x/y", "Y", {})).toBeNull();
  expect(closure(all, "b/top")).toEqual(["a/book", "a/base"]);
  expect(closure(all, "b/loop")).toEqual([]);
  expect(requiredInputs(all, "b/top")).toEqual(["l2", "trades"]);
  expect(computable(all, "a/base", ["trades"])).toBe(true);
  expect(computable(all, "b/top", ["l2"])).toBe(false);
  expect(computable(all, "b/top", ["l2", "trades"])).toBe(true);
  // Nothing establishes the data of an entry that only names itself.
  expect(computable(all, "b/loop", ["trades"])).toBe(false);
  expect(users(all, "depends").get("a/base")).toEqual(["a/book"]);
});

test("filters combine", () => {
  const ids = (f: Partial<typeof noFilters>) =>
    filter(all, { ...noFilters, ...f }).map((e) => e.id);
  expect(ids({})).toHaveLength(4);
  expect(ids({ available: ["trades"] })).toEqual(["a/base"]);
  expect(ids({ requires: "l2" })).toEqual(["a/book", "b/top"]);
  expect(ids({ dependsOn: "a/base" })).toEqual(["a/book", "b/top"]);
  expect(ids({ requires: "l2", fitted: "yes" })).toEqual(["a/book"]);
  expect(ids({ text: "old name" })).toEqual(["a/base"]);
  expect(ids({ operator: "ewma" })).toEqual(["a/base"]);
});

test("complexity and clock groups", () => {
  expect(complexity("O(1) per event")).toBe("constant");
  expect(complexity("amortized O(log W) per event")).toBe("logarithmic");
  expect(complexity("O(L log L) per bar")).toBe("log-linear");
  expect(complexity("O(W^2)")).toBe("superlinear");
  expect(complexity("O(min(W, L))")).toBe("grows with a size");
  expect(complexity("")).toBe("not stated");
  expect(clockDomain("each trade")).toBe("trades");
  expect(clockDomain("book updates and trades")).toBe("trades and book");
  expect(clockDomain("bar close")).toBe("bar, bucket or interval");
});

test("the custom feature tutorial table follows from its recurrence", () => {
  let [net, total] = [0, 0];
  const values = (
    [[1, 4], [-1, 2], [1, 2], [0, 5], null, [-1, 3]] as (
      [number, number] | null
    )[]
  ).map((trade) => {
    if (!trade) [net, total] = [0, 0];
    else if (trade[0]) {
      net = 0.5 * net + trade[0] * trade[1];
      total = 0.5 * total + trade[1];
    }
    return total > 0 ? net / total : null;
  });
  expect(values).toEqual([1, 0, 0.5, 0.5, null, -1]);
});
