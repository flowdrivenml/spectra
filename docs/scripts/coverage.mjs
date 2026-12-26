// Coverage of the original research: every source document and listed heading
// has an inventory entry, and every non-deferred entry names an existing page.
import { existsSync, readFileSync, readdirSync } from "node:fs";

const dir = "data/features";
const json = (file) => JSON.parse(readFileSync(file, "utf8"));
const documents = json(`${dir}/source-documents.json`);
const dispositions = [
  "dedicated",
  "operator",
  "alternative",
  "variant",
  "alias",
  "duplicate",
  "experimental",
  "needs-correction",
  "needs-research",
  "deferred",
];
const fields = [
  "id",
  "name",
  "family",
  "source",
  "heading",
  "original",
  "canonical",
  "disposition",
  "route",
  "note",
];

const problems = [];
const entries = [];
for (const file of readdirSync(`${dir}/inventory`).sort()) {
  if (!file.endsWith(".json")) continue;
  try {
    for (const entry of json(`${dir}/inventory/${file}`))
      entries.push({ ...entry, file });
  } catch (error) {
    problems.push(`${file}: ${error.message}`);
  }
}

const exists = (route) => {
  const path = "content/" + route.split("#")[0].replace(/^\/|\/$/g, "");
  return [".mdx", ".md", "/index.mdx", "/index.md"].some((end) =>
    existsSync(path + end),
  );
};

const ids = new Map();
for (const e of entries) {
  const where = `${e.file}: ${e.id ?? e.name ?? "?"}`;
  const missing = fields.filter(
    (f) => typeof e[f] !== "string" && !(f === "route" && e[f] === undefined),
  );
  if (missing.length)
    problems.push(`${where}: missing fields ${missing.join(", ")}`);
  if (ids.has(e.id))
    problems.push(`${where}: id also used in ${ids.get(e.id)}`);
  ids.set(e.id, e.file);
  if (!dispositions.includes(e.disposition))
    problems.push(`${where}: unknown disposition ${e.disposition}`);
  if (!Object.hasOwn(documents, e.source))
    problems.push(`${where}: unknown source ${e.source}`);
  if (e.route) {
    if (!exists(e.route))
      problems.push(`${where}: route has no page ${e.route}`);
  } else if (e.disposition !== "deferred") problems.push(`${where}: no route`);
}

const rows = [];
for (const [source, headings] of Object.entries(documents)) {
  const own = entries.filter((e) => e.source === source);
  const covered = new Set(own.map((e) => e.heading));
  const uncovered = headings.filter((h) => !covered.has(h));
  if (!own.length) problems.push(`${source}: no inventory entry`);
  for (const heading of uncovered)
    problems.push(`${source}: heading not in the inventory: ${heading}`);
  rows.push({
    source,
    entries: own.length,
    headings: headings.length
      ? `${headings.length - uncovered.length}/${headings.length}`
      : "-",
    deferred: own.filter((e) => e.disposition === "deferred").length,
  });
}

console.table(rows);
console.log(
  `${entries.length} entries, ${Object.keys(documents).length} source documents.`,
);
if (problems.length) {
  console.error(problems.join("\n"));
  console.error(`${problems.length} coverage problems.`);
  process.exit(1);
}
console.log("Coverage complete.");
