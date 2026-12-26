import { readFileSync, readdirSync } from "node:fs";
import { posix } from "node:path";
import type { Node, Root } from "fumadocs-core/page-tree";
import navigation from "../navigation.json" with { type: "json" };
import { isStatus, type Status } from "./status";
import { basePath } from "./site.mjs";

export function route(file: string) {
  return file.replace(/\.mdx?$/, "").replace(/(^|\/)index$/, "");
}

/** Optional `key: value` lines between `---` fences at the top of a page. */
export function read(file: string) {
  const text = readFileSync("content/" + file, "utf8");
  const block = text.match(/^---\n([\s\S]*?)\n---\n/);
  const meta: Record<string, string> = {};
  for (const line of block?.[1].split("\n") ?? []) {
    const at = line.indexOf(":");
    if (at > 0) meta[line.slice(0, at).trim()] = line.slice(at + 1).trim();
  }
  return { meta, body: block ? text.slice(block[0].length) : text };
}

export const pages = readdirSync("content", {
  recursive: true,
  encoding: "utf8",
})
  .filter((f) => /\.mdx?$/.test(f))
  .map((file) => {
    const { meta, body } = read(file);
    const title = body.match(/^# (.+)$/m)?.[1].replaceAll("`", "");
    if (!title) throw Error("Missing '# Title' in " + file);
    if (meta.status && !isStatus(meta.status))
      throw Error("Unknown status '" + meta.status + "' in " + file);
    if (!meta.description) throw Error("Missing description in " + file);
    const slug = route(file);
    return {
      slug,
      file,
      title,
      label: meta.nav ?? title,
      description: meta.description,
      status: meta.status as Status | undefined,
      url: "/" + slug,
      // Wide pages give diagrams the column used by the table of contents.
      wide: meta.wide === "true",
    };
  });

export function resolveLink(file: string, href: string) {
  if (!href || /^[a-z]+:|^#|^\//i.test(href)) return href;
  const target = href.split(/[?#]/, 1)[0];
  const suffix = href.slice(target.length);
  const path = posix.join(posix.dirname(file), target);
  if (/\.mdx?$/.test(path)) {
    if (!pages.some((p) => p.file === path))
      throw Error(file + " links to a missing page: " + href);
    return "/" + route(path) + "/" + suffix;
  }
  return basePath + "/" + path + suffix;
}

/** A family lists its overview, then every other page in content/features/<family>. */
type Item =
  | string
  | {
      title: string;
      open?: boolean;
      pages?: Item[];
      family?: string;
      overview?: string;
    };

const listed = new Set<string>();
function familyPages({
  family,
  overview,
  pages: first = [],
}: Exclude<Item, string>) {
  const head = overview ?? "features/" + family;
  const inside = (items: Item[]): string[] =>
    items.flatMap((p) => (typeof p === "string" ? [p] : inside(p.pages ?? [])));
  const taken = new Set([head, ...inside(first)]);
  const rest = pages
    .filter((p) => p.slug.startsWith("features/" + family + "/"))
    .filter((p) => !taken.has(p.slug))
    .sort((a, b) => a.label.localeCompare(b.label));
  return [head, ...first, ...rest.map((p) => p.slug)];
}
function nodes(items: Item[]): Node[] {
  return items.map((item): Node => {
    if (typeof item !== "string")
      return {
        type: "folder",
        name: item.title,
        defaultOpen: item.open ?? false,
        children: nodes(item.family ? familyPages(item) : (item.pages ?? [])),
      };
    const page = pages.find((p) => p.slug === item);
    if (!page) throw Error("navigation.json names a missing page: " + item);
    listed.add(item);
    return { type: "page", name: page.label, url: page.url };
  });
}
export const tree: Root = {
  name: "Spectra",
  children: nodes(navigation as Item[]),
};

const orphans = pages.filter((p) => !listed.has(p.slug));
if (orphans.length)
  throw Error(
    "Pages missing from navigation.json: " +
      orphans.map((p) => p.file).join(", "),
  );
