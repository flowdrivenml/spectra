/**
 * The subset of Mermaid used by the documentation: flowcharts with subgraphs
 * and two-state-diagram transitions. Anything else is an error, so that a new
 * construct is noticed at build time instead of being silently dropped.
 *
 * @param {string} definition
 */
export function parse(definition) {
  /** @type {Record<string, {label: string, tag?: string, mark?: boolean}>} */
  const nodes = {};
  /** @type {[string, string, string?, boolean?][]} */
  const edges = [];
  const [head, ...lines] = definition.trim().split("\n");
  const state = head.startsWith("stateDiagram");
  if (!state && !/^flowchart (LR|RL|TB|TD|BT)$/.test(head.trim()))
    throw Error("Unsupported diagram: " + head);
  let group;

  const node = (id, label) => {
    nodes[id] ??= { label: id };
    if (group) nodes[id].tag = group;
    if (label !== undefined)
      nodes[id].label = label.replace(/<br\s*\/?>/g, " ").trim();
    return id;
  };
  const shape =
    /^([A-Za-z0-9_]+)(?:\[\("?(.*?)"?\)\]|\["?(.*?)"?\]|\{"?(.*?)"?\})?/;
  const link =
    /^\s*(?:-->\|"?([^|]*?)"?\||-- (.+?) -->|(-\.->)|-\.\s*(.+?)\s*\.->|(-->))\s*/;

  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;
    if (state) {
      const m = line.match(
        /^(\[\*\]|\w+)\s*-->\s*(\[\*\]|\w+)(?:\s*:\s*(.+))?$/,
      );
      if (!m) throw Error("Unsupported line: " + line);
      const end = (name, id, label) => {
        if (name !== "[*]") return node(name);
        nodes[id] = { label, mark: true };
        return id;
      };
      edges.push([
        end(m[1], "_start", "Start"),
        end(m[2], "_end", "End"),
        m[3],
      ]);
      continue;
    }
    if (line.startsWith("subgraph ")) {
      group = line.slice(9).trim();
      continue;
    }
    if (line === "end") {
      group = undefined;
      continue;
    }
    let rest = line;
    const take = () => {
      const m = rest.match(shape);
      if (!m) throw Error("Unsupported line: " + line);
      rest = rest.slice(m[0].length);
      return node(m[1], m[2] ?? m[3] ?? m[4]);
    };
    let from = take();
    while (rest.trim()) {
      const m = rest.match(link);
      if (!m) throw Error("Unsupported line: " + line);
      rest = rest.slice(m[0].length);
      const to = take();
      edges.push([from, to, m[1] ?? m[2] ?? m[4], !!(m[3] || m[4])]);
      from = to;
    }
  }
  return { nodes, edges };
}
