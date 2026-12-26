import { readFileSync, readdirSync } from "node:fs";
import { posix } from "node:path";
import type { Node, Root } from "fumadocs-core/page-tree";
import navigation from "../navigation.json" with { type: "json" };
import { sectionOf, type Section } from "./sections";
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
      section: sectionOf("/" + slug),
      /** Design pages that a documentation page implements. */
      proposal: (meta.proposal ?? "")
        .split(",")
        .flatMap((p) => route(p.trim()) || []),
      // Wide pages give diagrams the column used by the table of contents.
      wide: meta.wide === "true",
    };
  });

export type Page = (typeof pages)[number];

/** Implementation pages link to the proposal; the reverse is derived here. */
export function counterparts(page: Page): Page[] {
  if (page.section.startsWith("documentation/"))
    return page.proposal.map((slug) => {
      const found = pages.find(
        (p) => p.slug === slug && p.section === "proposal",
      );
      if (!found)
        throw Error(page.file + " names a missing proposal page: " + slug);
      return found;
    });
  return pages.filter((p) => p.proposal.includes(page.slug));
}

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
      /** After the listed pages, every other page below this route. */
      directory?: string;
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
const inside = (items: Item[]): string[] =>
  items.flatMap((p) => (typeof p === "string" ? [p] : inside(p.pages ?? [])));
/** Pages that navigation.json places by name. */
const placed = new Set(
  Object.values(navigation as Record<Section, Item[]>).flatMap(inside),
);

/** Pages nobody has placed follow, without editing navigation.json. */
function directoryPages({
  directory,
  pages: first = [],
}: Exclude<Item, string>): Item[] {
  const rest = pages
    .filter((p) => p.slug.startsWith(directory + "/") && !placed.has(p.slug))
    .sort((a, b) => a.label.localeCompare(b.label));
  return [...first, ...rest.map((p) => p.slug)];
}
function nodes(items: Item[], section: Section): Node[] {
  return items.flatMap((item): Node[] => {
    if (typeof item !== "string") {
      const children = nodes(
        item.family
          ? familyPages(item)
          : item.directory
            ? directoryPages(item)
            : (item.pages ?? []),
        section,
      );
      if (!children.length) return [];
      return [
        {
          type: "folder",
          name: item.title,
          defaultOpen: item.open ?? false,
          children,
        },
      ];
    }
    const page = pages.find((p) => p.slug === item);
    if (!page) throw Error("navigation.json names a missing page: " + item);
    if (page.section !== section)
      throw Error(item + " does not belong to the " + section + " tree");
    listed.add(item);
    return [{ type: "page", name: page.label, url: page.url }];
  });
}

/** One independent sidebar per section. */
export const trees = Object.fromEntries(
  Object.entries(navigation as Record<Section, Item[]>).map(
    ([section, items]) => [
      section,
      { name: "Spectra", children: nodes(items, section as Section) },
    ],
  ),
) as Record<Section, Root>;

pages.forEach(counterparts);

const orphans = pages.filter((p) => !listed.has(p.slug));
if (orphans.length)
  throw Error(
    "Pages missing from navigation.json: " +
      orphans.map((p) => p.file).join(", "),
  );
