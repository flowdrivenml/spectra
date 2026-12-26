import { compile } from "@mdx-js/mdx";
import type { Node } from "fumadocs-core/page-tree";
import type { Root } from "hast";
import { toString } from "hast-util-to-string";
import { visit } from "unist-util-visit";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import { headingId } from "@/lib/heading-id";
import { pages, read, trees } from "@/lib/source";
import type { Section } from "@/lib/search";

export const dynamic = "force-static";

// Index the same heading text and duplicate suffixes as the rendered pages,
// before syntax highlighters and math renderers add presentation markup.
export async function GET() {
  const index: Section[] = [];
  const trails = new Map<string, string[]>();
  function breadcrumbs(nodes: Node[], trail: string[]) {
    for (const node of nodes) {
      if (node.type === "folder")
        breadcrumbs(node.children, [...trail, String(node.name)]);
      if (node.type === "page") trails.set(node.url, trail);
    }
  }
  for (const tree of Object.values(trees)) breadcrumbs(tree.children, []);

  for (const { title, url, file, section: scope } of pages) {
    const used = new Set<string>();
    function section(heading = "", anchor = ""): Section {
      const entry = {
        title,
        section: scope,
        trail: trails.get(url) ?? [],
        url: url + "/" + anchor,
        heading,
        body: "",
      };
      index.push(entry);
      return entry;
    }
    let current = section();
    function collect() {
      return (tree: Root) => {
        visit(tree, (node) => {
          if (node.type === "element" && /^h[1-6]$/.test(node.tagName)) {
            const label = toString(node);
            const id = headingId(label, used);
            if (/^h[23]$/.test(node.tagName))
              current = section(label, "#" + id);
          }
          if (node.type === "text") current.body += node.value + " ";
        });
      };
    }
    await compile(read(file).body, {
      format: file.endsWith(".md") ? "md" : "mdx",
      remarkPlugins: [remarkGfm, remarkMath],
      rehypePlugins: [collect],
    });
  }
  return Response.json(
    index.map((entry) => ({
      ...entry,
      body: entry.body.replace(/\s+/g, " ").trim(),
    })),
  );
}
