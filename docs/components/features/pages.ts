// Server only: catalogue entries read from page frontmatter at build time.
import { entry, type Entry } from "@/lib/features/catalogue";
import { pages, read } from "@/lib/source";

export const featurePages = pages
  .filter((p) => p.slug.startsWith("features/"))
  .map((p) => ({ ...p, id: p.slug.slice("features/".length) }));

let cache: Entry[] | undefined;
export function entries() {
  cache ??= featurePages
    .flatMap((p) => entry(p.id, p.title, read(p.file).meta) ?? [])
    .sort((a, b) => a.title.localeCompare(b.title));
  return cache;
}
