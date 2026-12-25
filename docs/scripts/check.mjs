// Verify every internal link, asset and fragment in the static export.
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { basePath, origin } from "../lib/site.mjs";

const pages = readdirSync("out", { recursive: true, encoding: "utf8" }).filter(
  (f) => f.endsWith(".html"),
);
if (!pages.includes("index.html")) throw Error("Build the site first.");

const cache = new Map();
function anchors(file) {
  if (!cache.has(file)) {
    // Ignore serialized React payloads: they repeat markup as strings.
    const html = readFileSync(file, "utf8").replace(
      /<script[\s\S]*?<\/script>/g,
      "",
    );
    cache.set(file, {
      html,
      ids: [...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]),
    });
  }
  return cache.get(file);
}

const problems = new Set();
for (const page of pages) {
  const file = join("out", page);
  const { html, ids } = anchors(file);
  const repeated = ids.filter((id, i) => ids.indexOf(id) !== i);
  for (const id of repeated) problems.add(`${page}: duplicate #${id}`);
  if (html.includes("katex-error")) problems.add(`${page}: invalid equation`);
  const base = origin + basePath + "/" + page.replace(/index\.html$/, "");
  // Next emits resource hints for the origin itself; they are not links.
  const links = html.replace(/<link rel="preconnect"[^>]*>/g, "");
  for (const [, link] of links.matchAll(/\s(?:href|src)="([^"]+)"/g)) {
    const url = new URL(link.replaceAll("&amp;", "&"), base);
    if (url.origin !== origin) continue;
    // A full address of a sibling project's Pages site is external.
    if (/^https?:/.test(link) && !url.pathname.startsWith(basePath + "/"))
      continue;
    if (!url.pathname.startsWith(basePath + "/")) {
      problems.add(`${page}: link outside the project prefix ${link}`);
      continue;
    }
    let target = join("out", url.pathname.slice(basePath.length));
    if (existsSync(target) && statSync(target).isDirectory())
      target = join(target, "index.html");
    if (!existsSync(target)) problems.add(`${page}: missing ${link}`);
    else if (url.hash && target.endsWith(".html")) {
      const id = decodeURIComponent(url.hash.slice(1));
      if (!anchors(target).ids.includes(id))
        problems.add(`${page}: missing fragment ${link}`);
    }
  }
}
if (problems.size) {
  console.error([...problems].sort().join("\n"));
  process.exit(1);
}
console.log(`Checked ${pages.length} pages: links, assets and fragments OK.`);
