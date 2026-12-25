import { Graph, layout, type Point } from "@dagrejs/dagre";
import { MarkerType, type Edge, type Node } from "@xyflow/react";
import type { GraphSpec } from "@/data/graphs";

export type RoutedEdge = Edge<{ points: Point[]; x: number; y: number }>;
const width = 178,
  height = 62;

export function arrange(spec: GraphSpec) {
  const graph = new Graph().setGraph({
    rankdir: spec.direction ?? "TB",
    nodesep: 26,
    ranksep: 44,
    edgesep: 16,
    marginx: 8,
    marginy: 8,
  });
  for (const id in spec.nodes) graph.setNode(id, { width, height });
  for (const [from, to, label] of spec.edges) {
    if (!graph.hasNode(from) || !graph.hasNode(to))
      throw Error("Undefined endpoint in " + spec.title);
    graph.setEdge(from, to, {
      width: label ? label.length * 7 + 12 : 0,
      height: label ? 22 : 0,
      labelpos: "c",
    });
  }
  layout(graph);
  const nodes: Node[] = Object.entries(spec.nodes).map(([id, node]) => {
    const { x, y } = graph.node(id);
    return {
      id,
      data: { label: node.label },
      ariaLabel: node.label,
      position: { x: x - width / 2, y: y - height / 2 },
      style: { width, height },
    };
  });
  const edges: RoutedEdge[] = spec.edges.map(
    ([source, target, label, dashed]) => ({
      id: source + "-" + target,
      source,
      target,
      label,
      type: "route",
      className: dashed ? "dashed" : "",
      data: graph.edge(source, target),
      markerEnd: { type: MarkerType.ArrowClosed, width: 16, height: 16 },
    }),
  );
  return {
    nodes,
    edges,
    width: graph.graph().width as number,
    height: graph.graph().height as number,
  };
}
