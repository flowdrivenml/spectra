import { Graph, layout } from "@dagrejs/dagre";

export type Point = { x: number; y: number };
export type DiagramNode = {
  label: string;
  /** Small capitals above the label, for a group or a state. */
  tag?: string;
  /** A start or end mark rather than a stage. */
  mark?: boolean;
  summary?: string;
  inputs?: string;
  outputs?: string;
  history?: string;
  href?: string;
};
export type DiagramEdge = [
  from: string,
  to: string,
  label?: string,
  dashed?: boolean,
];
export type Placed = Point & { w: number; h: number };
export type Route = { points: Point[]; label?: Point };

const WIDTH = 200;
const SEP = 48;

export function size(node: DiagramNode) {
  if (node.mark) return { w: 40, h: 40 };
  const lines = wrap(node.label).length + (node.tag ? 1 : 0);
  return { w: WIDTH, h: 96 + Math.max(0, lines - 2) * 26 };
}

/** Greedy wrap, so the drawing is the same on the server and in the browser. */
export function wrap(label: string) {
  const limit = label.length > 18 ? 21 : 18;
  const lines: string[] = [];
  for (const word of label.split(/\s+/)) {
    const last = lines.at(-1);
    if (last !== undefined && (last + " " + word).length <= limit)
      lines[lines.length - 1] = last + " " + word;
    else lines.push(word);
  }
  return lines;
}

/** Right-angled path with rounded corners through the given points. */
export function rounded(points: Point[], radius = 16) {
  const p = points.filter(
    (a, i) => !i || a.x !== points[i - 1].x || a.y !== points[i - 1].y,
  );
  let d = `M${p[0].x} ${p[0].y}`;
  for (let i = 1; i < p.length - 1; i++) {
    const [a, b, c] = [p[i - 1], p[i], p[i + 1]];
    const inward = Math.hypot(b.x - a.x, b.y - a.y);
    const outward = Math.hypot(c.x - b.x, c.y - b.y);
    const r = Math.min(radius, inward / 2, outward / 2);
    const from = {
      x: b.x - ((b.x - a.x) / inward) * r,
      y: b.y - ((b.y - a.y) / inward) * r,
    };
    const to = {
      x: b.x + ((c.x - b.x) / outward) * r,
      y: b.y + ((c.y - b.y) / outward) * r,
    };
    d += ` L${from.x} ${from.y} Q${b.x} ${b.y} ${to.x} ${to.y}`;
  }
  return d + ` L${p.at(-1)!.x} ${p.at(-1)!.y}`;
}

/**
 * Dagre ranks the nodes and reserves a free column for every long edge. The
 * edges are then redrawn at right angles, turning only in the gaps between
 * rows, so they never cross a node.
 */
export function arrange(
  nodes: Record<string, DiagramNode>,
  edges: DiagramEdge[],
) {
  const graph = new Graph({ multigraph: true }).setGraph({
    rankdir: "TB",
    nodesep: 34,
    ranksep: SEP,
    edgesep: 30,
  });
  for (const id in nodes) {
    const { w, h } = size(nodes[id]);
    graph.setNode(id, { width: w, height: h });
  }
  // Stagger the children of a very wide fan so the drawing stays readable.
  const fan = new Map<string, number>();
  const parents = new Set(edges.map(([from]) => from));
  edges.forEach(([from, to, label], i) => {
    if (!graph.hasNode(from) || !graph.hasNode(to))
      throw Error(`Undefined endpoint ${from} to ${to}`);
    if (from === to) return;
    const n = fan.get(from) ?? 0;
    const wide = edges.filter((e) => e[0] === from).length > 4;
    if (!parents.has(to)) fan.set(from, n + 1);
    graph.setEdge(
      from,
      to,
      {
        minlen: wide && !parents.has(to) ? 1 + (n % 3) : 1,
        width: label ? label.length * 8 + 16 : 0,
        height: label ? 24 : 0,
        labelpos: "c",
      },
      String(i),
    );
  });
  layout(graph);

  const placed: Record<string, Placed> = {};
  for (const id in nodes) {
    const { x, y } = graph.node(id);
    const { w, h } = size(nodes[id]);
    placed[id] = { x: x - w / 2, y: y - h / 2, w, h };
  }
  // Rows of nodes, as vertical bands that edges may not turn inside.
  const bands: [number, number][] = [];
  for (const box of Object.values(placed).sort((a, b) => a.y - b.y)) {
    const last = bands.at(-1);
    if (last && box.y <= last[1]) last[1] = Math.max(last[1], box.y + box.h);
    else bands.push([box.y, box.y + box.h]);
  }
  const gapAbove = (i: number) =>
    i ? (bands[i - 1][1] + bands[i][0]) / 2 : bands[0][0] - SEP / 2;
  const gapBelow = (i: number) =>
    i < bands.length - 1
      ? (bands[i][1] + bands[i + 1][0]) / 2
      : bands[i][1] + SEP / 2;
  const bandOf = (y: number) => bands.findIndex(([a, b]) => y >= a && y <= b);

  const free = (x: number, y1: number, y2: number) => {
    const inPath = Object.values(placed).filter(
      (box) => Math.min(y1, y2) < box.y + box.h && Math.max(y1, y2) > box.y,
    );
    const clear = (at: number) =>
      inPath.every((box) => at < box.x - 4 || at > box.x + box.w + 4);
    if (clear(x)) return x;
    return inPath
      .flatMap((box) => [box.x - 17, box.x + box.w + 17])
      .filter(clear)
      .sort((a, b) => Math.abs(a - x) - Math.abs(b - x))[0];
  };

  const routes: Route[] = edges.map(([from, to, label], i) => {
    const a = placed[from];
    const b = placed[to];
    if (from === to) {
      const x = a.x + a.w;
      const y = a.y + a.h / 2;
      return {
        points: [
          { x, y: y - 18 },
          { x: x + 26, y: y - 18 },
          { x: x + 26, y: y + 18 },
          { x, y: y + 18 },
        ],
        label: label ? { x: x + 26, y: y + 32 } : undefined,
      };
    }
    const data = graph.edge(from, to, String(i)) as {
      points: Point[];
      x?: number;
    };
    const start = { x: a.x + a.w / 2, y: a.y + a.h - 2 };
    const end = { x: b.x + b.w / 2, y: b.y + 2 };
    const down = b.y > a.y;
    const source = bandOf(a.y + a.h / 2);
    const target = bandOf(b.y + b.h / 2);
    // One column per row passed on the way.
    const columns: { band: number; x: number }[] = [];
    for (const point of data.points.slice(1, -1)) {
      const band = bandOf(point.y);
      if (band >= 0 && band !== source && band !== target)
        columns.push({ band, x: point.x });
    }
    // Where the edge turns, and the column it then follows.
    const turns: { x: number; y: number }[] = [];
    if (!down) {
      // Going back up: step into a lane before rising, not through itself.
      const lane = columns.shift()?.x ?? Math.min(a.x, b.x) - 17;
      turns.push({ x: lane, y: gapBelow(source) });
    }
    for (const column of columns)
      turns.push({
        x: column.x,
        y: down ? gapAbove(column.band) : gapBelow(column.band),
      });
    turns.push({ x: end.x, y: gapAbove(target) });
    // Move any column that would run through a node to the nearest free one.
    for (let t = 0; t < turns.length - 1; t++)
      turns[t].x = free(turns[t].x, turns[t].y, turns[t + 1].y);
    const points = [start];
    let x = start.x;
    for (const turn of turns) {
      points.push({ x, y: turn.y }, { x: turn.x, y: turn.y });
      x = turn.x;
    }
    if (!turns.length) points.push({ x, y: gapBelow(source) });
    points.push(end);
    const middle = turns.length > 1 ? turns.at(-2)! : undefined;
    return {
      points,
      label: label
        ? {
            x: middle?.x ?? (start.x + end.x) / 2,
            y: turns.at(-1)!.y,
          }
        : undefined,
    };
  });
  return { placed, routes };
}
