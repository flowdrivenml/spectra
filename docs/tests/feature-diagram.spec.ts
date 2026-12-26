import { expect, test } from "@playwright/test";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { arrange } from "../components/diagrams/layout";
import { graphs } from "../data/graphs";
import { parse } from "../lib/mermaid.mjs";

const definitions = (
  readdirSync("content", { recursive: true }) as string[]
).flatMap((file) =>
  file.endsWith(".mdx")
    ? [
        ...readFileSync(join("content", file), "utf8").matchAll(
          /^```mermaid[^\n]*\n([\s\S]*?)^```/gm,
        ),
      ].map((m) => [file, m[1]])
    : [],
);

/** No edge segment may pass through a node it does not connect. */
function crossings(spec: Parameters<typeof arrange>) {
  const [nodes, edges] = spec;
  const { placed, routes } = arrange(nodes, edges);
  return routes.flatMap((route, i) =>
    route.points.slice(1).flatMap((b, j) => {
      const a = route.points[j];
      return Object.entries(placed)
        .map(([id, box]) => {
          // An edge may touch its own ends, but not run through them.
          const own = id === edges[i][0] || id === edges[i][1] ? 4 : 0;
          const inner = {
            x: box.x + own,
            y: box.y + own,
            w: box.w - own * 2,
            h: box.h - own * 2,
          };
          return [id, inner] as const;
        })
        .filter(
          ([, box]) =>
            Math.max(a.x, b.x) > box.x &&
            Math.min(a.x, b.x) < box.x + box.w &&
            Math.max(a.y, b.y) > box.y &&
            Math.min(a.y, b.y) < box.y + box.h,
        )
        .map(([id]) => `${edges[i][0]}->${edges[i][1]} crosses ${id}`);
    }),
  );
}

test("every Mermaid diagram parses and no edge crosses a node", () => {
  expect(definitions.length).toBeGreaterThan(15);
  for (const [file, definition] of definitions) {
    const { nodes, edges } = parse(definition);
    expect(edges.length, file).toBeGreaterThan(0);
    expect(crossings([nodes, edges]), file).toEqual([]);
  }
});

test("no edge of a catalogued graph crosses a node", () => {
  for (const [name, spec] of Object.entries(graphs))
    expect(crossings([spec.nodes, spec.edges]), name).toEqual([]);
});

test("labels and dashed links survive parsing", () => {
  const { nodes, edges } = parse(
    "flowchart LR\n A[One] -.varies.-> B{Two?}\n B -- yes --> C[(Store)]",
  );
  expect(Object.values(nodes).map((n) => n.label)).toEqual([
    "One",
    "Two?",
    "Store",
  ]);
  expect(edges).toEqual([
    ["A", "B", "varies", true],
    ["B", "C", "yes", false],
  ]);
});
