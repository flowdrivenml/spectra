// Pure logic of the Feature Laboratory page. Website demonstration code only.
import { createRunner, defaults } from "../sampling/runner";
import { operator } from "../sampling/registry";
import type { MarketEvent, Params } from "../sampling/types";
import { rls, slope } from "./demos/impact";

// ---------------------------------------------------------------------------
// Composition graph. A node's key is its operation, its own parameters and the
// keys of its inputs, so identical work has one node and a changed parameter
// changes the key of that node and of everything downstream, and nothing else.

export type Node = {
  key: string;
  op: Op;
  label: string;
  args: Record<string, number | string>;
  inputs: string[];
};
type Op =
  | "trades"
  | "book"
  | "qty"
  | "side"
  | "price"
  | "signed"
  | "notional"
  | "signedNotional"
  | "abs"
  | "mid"
  | "change"
  | "cumsum"
  | "rollingSum"
  | "eventEwma"
  | "timeEwma"
  | "share"
  | "zscore"
  | "boundary"
  | "sample";

export const measures = {
  volume: "Trade volume (unsigned)",
  signed: "Signed volume",
  signedNotional: "Signed notional",
  midChange: "Mid-price change (book branch)",
} as const;
export const temporals = {
  none: "None (the raw value)",
  eventEwma: "EWMA per observation",
  timeEwma: "Time-decayed mean",
  rollingSum: "Rolling sum",
  cumsum: "Cumulative sum",
} as const;
export const normalizations = {
  none: "None",
  share: "Ratio to the same operator on magnitudes",
  zscore: "Rolling z-score",
} as const;
export const boundaries = {
  none: "No sampling",
  tick: "Tick bars",
  volume: "Volume bars",
  dollar: "Dollar bars",
  time: "Time bars",
} as const;

export type Branch = {
  measure: keyof typeof measures;
  temporal: keyof typeof temporals;
  /** Half-life (observations or ms) or window length of the temporal node. */
  length: number;
  normalization: keyof typeof normalizations;
  window: number;
};
export type Config = {
  a: Branch;
  b: Branch;
  rule: keyof typeof boundaries;
  threshold: number;
};

export const thresholds: Record<
  Exclude<Config["rule"], "none">,
  { key: string; label: string; value: number }
> = {
  tick: { key: "trades", label: "Trades per bar", value: 10 },
  volume: { key: "volume", label: "Volume per bar", value: 50 },
  dollar: { key: "notional", label: "Notional per bar", value: 50_000 },
  time: { key: "interval", label: "Interval (ms)", value: 3000 },
};

/** A ratio of signed to magnitude needs a signed measure. */
export const allowedNormalizations = (measure: Branch["measure"]) =>
  (Object.keys(normalizations) as Branch["normalization"][]).filter(
    (n) => n !== "share" || measure !== "volume",
  );

export type Graph = {
  /** Topological order: inputs come before their consumers. */
  nodes: Node[];
  a: string;
  b: string;
  usedBy: Record<string, "A" | "B" | "shared">;
};

export function buildGraph(config: Config): Graph {
  const nodes = new Map<string, Node>();
  const add = (
    op: Op,
    label: string,
    inputs: string[] = [],
    args: Node["args"] = {},
  ) => {
    const key = `${op}${JSON.stringify(args)}(${inputs.join(",")})`;
    if (!nodes.has(key)) nodes.set(key, { key, op, label, args, inputs });
    return key;
  };
  const measure = (m: Branch["measure"]) => {
    if (m === "midChange") {
      const mid = add("mid", "Mid-price", [add("book", "Book updates")]);
      return add("change", "Mid change", [mid]);
    }
    const trades = add("trades", "Trades");
    const qty = add("qty", "Trade volume", [trades]);
    if (m === "volume") return qty;
    const side = add("side", "Trade direction", [trades]);
    if (m === "signed") return add("signed", "Signed volume", [side, qty]);
    const price = add("price", "Trade price", [trades]);
    const notional = add("notional", "Notional", [price, qty]);
    return add("signedNotional", "Signed notional", [side, notional]);
  };
  const temporal = (x: string, branch: Branch) => {
    const h = branch.length;
    switch (branch.temporal) {
      case "none":
        return x;
      case "cumsum":
        return add("cumsum", "Cumulative sum", [x]);
      case "rollingSum":
        return add("rollingSum", `Rolling sum, W=${h}`, [x], { W: h });
      case "eventEwma":
        return add("eventEwma", `EWMA, h=${h}`, [x], { h });
      case "timeEwma":
        return add("timeEwma", `Time mean, h=${h} ms`, [x], { h });
    }
  };
  const branch = (b: Branch) => {
    const x = measure(b.measure);
    const y = temporal(x, b);
    const n = allowedNormalizations(b.measure).includes(b.normalization)
      ? b.normalization
      : "none";
    if (n === "zscore")
      return add("zscore", `z-score, W=${b.window}`, [y], { W: b.window });
    if (n === "share") {
      const magnitude = temporal(add("abs", "Magnitude", [x]), b);
      return add("share", "Ratio", [y, magnitude]);
    }
    return y;
  };
  const heads = [branch(config.a), branch(config.b)];
  const bounds =
    config.rule === "none"
      ? null
      : add(
          "boundary",
          `${boundaries[config.rule]}, ${config.threshold}`,
          [add("trades", "Trades")],
          { rule: config.rule, threshold: config.threshold },
        );
  const [a, b] = bounds
    ? heads.map((head) => add("sample", "Sample at boundary", [head, bounds]))
    : heads;
  const reach = (from: string, seen = new Set<string>()) => {
    seen.add(from);
    for (const input of nodes.get(from)!.inputs) reach(input, seen);
    return seen;
  };
  const inA = reach(a);
  const inB = reach(b);
  const usedBy: Graph["usedBy"] = {};
  for (const key of nodes.keys())
    usedBy[key] =
      inA.has(key) && inB.has(key) ? "shared" : inA.has(key) ? "A" : "B";
  return { nodes: [...nodes.values()], a, b, usedBy };
}

/** Which nodes of `next` can keep the state built for `previous`. */
export function invalidation(previous: Graph, next: Graph) {
  const old = new Set(previous.nodes.map((n) => n.key));
  return {
    reused: next.nodes.filter((n) => old.has(n.key)).map((n) => n.key),
    recomputed: next.nodes.filter((n) => !old.has(n.key)).map((n) => n.key),
  };
}

export type Row = {
  value: Record<string, number | null>;
  /** Nodes that received a new observation at this event. */
  updated: Set<string>;
};

type Cell = { step(inputs: (number | null)[], t: number): number | null };

function cell(node: Node): Cell {
  const h = Number(node.args.h);
  const W = Number(node.args.W);
  let last: number | null = null;
  let top = 0;
  let mass = 0;
  let time = 0;
  const window: number[] = [];
  const product = ([x, y]: (number | null)[]) =>
    x === null || y === null ? null : x * y;
  switch (node.op) {
    case "signed":
    case "signedNotional":
    case "notional":
      return { step: product };
    case "abs":
      return { step: ([x]) => (x === null ? null : Math.abs(x)) };
    case "change":
      return {
        step: ([x]) => {
          const change = x === null || last === null ? null : x - last;
          last = x;
          return change;
        },
      };
    case "cumsum":
      return { step: ([x]) => (x === null ? last : (last = (last ?? 0) + x)) };
    case "rollingSum":
      return {
        step: ([x]) => {
          if (x !== null) window.push(x);
          if (window.length > W) window.shift();
          return window.length < W ? null : window.reduce((a, v) => a + v, 0);
        },
      };
    case "eventEwma":
      return {
        step: ([x]) => {
          if (x === null) return last;
          const alpha = 1 - 2 ** (-1 / h);
          return (last = last === null ? x : last + alpha * (x - last));
        },
      };
    case "timeEwma":
      // Decayed sum over decayed count: two events at one time both count.
      return {
        step: ([x], t) => {
          if (x === null) return last;
          const decay = 2 ** (-(t - time) / h);
          top = top * decay + x;
          mass = mass * decay + 1;
          time = t;
          return (last = top / mass);
        },
      };
    case "share":
      return { step: ([x, m]) => (x === null || !m ? null : x / m) };
    case "zscore":
      return {
        step: ([x]) => {
          if (x !== null) window.push(x);
          if (window.length > W) window.shift();
          if (x === null || window.length < W) return null;
          const mean = window.reduce((a, v) => a + v, 0) / W;
          const variance = window.reduce((a, v) => a + (v - mean) ** 2, 0) / W;
          return variance > 1e-24 ? (x - mean) / Math.sqrt(variance) : null;
        },
      };
    default:
      throw Error("No stateful cell for " + node.op);
  }
}

/** Evaluates every node once per event, in topological order. */
export function evaluate(graph: Graph, events: MarketEvent[]): Row[] {
  const boundary = graph.nodes.find((n) => n.op === "boundary");
  const rule = boundary?.args.rule as Exclude<Config["rule"], "none">;
  const sampler = () => {
    const op = operator(rule);
    return createRunner(op, {
      ...(defaults(op) as Params),
      [thresholds[rule].key]: Number(boundary!.args.threshold),
    });
  };
  let runner = boundary ? sampler() : null;
  let bars = 0;
  let cells = new Map<string, Cell>();
  const held: Record<string, number | null> = {};
  const rows: Row[] = [];
  let segmentStart = 0;

  events.forEach((event, seq) => {
    const updated = new Set<string>();
    const closed = runner?.push(event).closed;
    if (event.kind === "gap") {
      cells = new Map();
      for (const key in held) held[key] = null;
      segmentStart = seq + 1;
    }
    for (const node of graph.nodes) {
      const { key, op, inputs } = node;
      held[key] ??= null;
      if (event.kind === "gap") continue;
      const own = "venue" in event ? (event.venue ?? "A") === "A" : true;
      if (op === "trades" || op === "book") {
        if (own && event.kind === (op === "trades" ? "trade" : "book"))
          updated.add(key);
      } else if (op === "boundary") {
        if (closed) {
          bars += 1;
          updated.add(key);
        }
        held[key] = bars;
      } else if (op === "sample") {
        const [head, bounds] = inputs;
        if (!updated.has(bounds) || !closed) continue;
        updated.add(key);
        // A time bar closed by a later event must not see that event.
        if (closed.lastSeq < seq && rule === "time") {
          const h = Number(boundary!.args.threshold);
          const end = Math.ceil(closed.openTime / h) * h;
          let j = seq - 1;
          while (j >= segmentStart && events[j].t > end) j--;
          held[key] = j >= segmentStart ? rows[j].value[head] : null;
        } else held[key] = held[head];
      } else {
        if (!inputs.some((i) => updated.has(i))) continue;
        updated.add(key);
        if (op === "qty" || op === "side" || op === "price") {
          if (event.kind === "trade") held[key] = event[op];
        } else if (op === "mid") {
          if (event.kind === "book")
            held[key] =
              event.bids.length && event.asks.length
                ? (event.bids[0][0] + event.asks[0][0]) / 2
                : null;
        } else {
          if (!cells.has(key)) cells.set(key, cell(node));
          held[key] = cells.get(key)!.step(
            inputs.map((i) => held[i]),
            event.t,
          );
        }
      }
    }
    rows.push({ value: { ...held }, updated });
  });
  return rows;
}

// ---------------------------------------------------------------------------
// Market impact: one point per bar of N trades.

export const drivers = {
  signed: ["Signed volume", "units"],
  sqrtNotional: ["Signed square root of notional", "√(tick·unit)"],
  count: ["Signed trade count", "trades"],
  ofi: ["Best-quote order flow imbalance", "units"],
} as const;
export type Driver = keyof typeof drivers;
export type Point = { x: number; y: number; seq: number };

/** y is the mid change in ticks between consecutive bar closes. */
export function impactBars(
  events: MarketEvent[],
  trades: number,
  driver: Driver,
): Point[] {
  const points: Point[] = [];
  let mid: number | null = null;
  let previousMid: number | null = null;
  let quote: [number, number, number, number] | null = null;
  let x = 0;
  let n = 0;
  events.forEach((e, seq) => {
    if (e.kind === "gap") {
      mid = previousMid = quote = null;
      x = n = 0;
    } else if (e.kind === "book" && e.venue !== "B") {
      if (!e.bids.length || !e.asks.length) return;
      const [bid, bidSize] = e.bids[0];
      const [ask, askSize] = e.asks[0];
      mid = (bid + ask) / 2;
      if (driver === "ofi" && quote) {
        const [b, qb, a, qa] = quote;
        x +=
          (bid >= b ? bidSize : 0) -
          (bid <= b ? qb : 0) -
          (ask <= a ? askSize : 0) +
          (ask >= a ? qa : 0);
      }
      quote = [bid, bidSize, ask, askSize];
    } else if (e.kind === "trade" && e.venue !== "B") {
      if (driver === "signed") x += e.side * e.qty;
      else if (driver === "count") x += e.side;
      else if (driver === "sqrtNotional")
        x += e.side * Math.sqrt(e.price * e.qty);
      if (++n < trades) return;
      if (mid !== null && previousMid !== null)
        points.push({ x, y: mid - previousMid, seq });
      previousMid = mid;
      x = n = 0;
    }
  });
  return points;
}

export type Fit = {
  intercept: { a: number; b: number } | null;
  origin: number | null;
  rolling: number | null;
  recursive: number | null;
};

/** Every fit after bar k uses bars 0..k only. */
export function impactFits(
  points: Point[],
  window: number,
  halfLife: number,
): Fit[] {
  const pairs = points.map((p) => [p.x, p.y] as [number, number]);
  // A wide prior makes the start of the recursion close to least squares.
  let state = { beta: [0], P: [[1e4]] };
  return pairs.map(([x, y], k) => {
    const seen = pairs.slice(0, k + 1);
    const b = slope(seen, true);
    state = rls(state, [x], y, 2 ** (-1 / halfLife));
    const mean = (i: 0 | 1) => seen.reduce((s, p) => s + p[i], 0) / seen.length;
    return {
      intercept: b === null ? null : { a: mean(1) - b * mean(0), b },
      origin: slope(seen, false),
      rolling: k + 1 < window ? null : slope(seen.slice(-window), true),
      recursive: state.beta[0],
    };
  });
}

/** In-sample residual sum of squares of y = a + b x over the given bars. */
export const rss = (points: Point[], a: number, b: number) =>
  points.reduce((s, p) => s + (p.y - a - b * p.x) ** 2, 0);

// ---------------------------------------------------------------------------
// Liquidity history: one bid price observed from 0 to 200 ms.

export type Change = { t: number; size: number; sold?: number };
export const END = 200;

export const histories: Record<string, { name: string; changes: Change[] }> = {
  quiet: { name: "A: untouched", changes: [{ t: 0, size: 10 }] },
  busy: {
    name: "B: churned",
    changes: [
      { t: 0, size: 10 },
      { t: 40, size: 30 },
      { t: 90, size: 10 },
      { t: 120, size: 4, sold: 6 },
      { t: 160, size: 10 },
    ],
  },
  emptied: {
    name: "C: emptied and refilled",
    changes: [
      { t: 0, size: 10 },
      { t: 60, size: 0, sold: 10 },
      { t: 180, size: 10 },
    ],
  },
};

/**
 * What a feed publishing every `interval` ms shows. Trades are still reported,
 * so executions accumulate until the next publication.
 */
export function history(changes: Change[], interval: number) {
  let size: number | null = null;
  let time = 0;
  let next = 0;
  let pending = 0;
  const out = {
    final: 0,
    additions: 0,
    reductions: 0,
    executed: 0,
    episodes: 0,
    meanSize: 0,
    occupied: 0,
    published: [] as [number, number][],
  };
  const times: number[] = [];
  for (let t = 0; t < END; t += interval) times.push(t);
  times.push(END);
  let current = 0;
  for (const t of times) {
    while (next < changes.length && changes[next].t <= t) {
      current = changes[next].size;
      pending += changes[next].sold ?? 0;
      next++;
    }
    if (size !== null) {
      out.meanSize += (size * (t - time)) / END;
      if (size > 0) out.occupied += (t - time) / END;
      const net = current - size + pending;
      out.additions += Math.max(net, 0);
      out.reductions += Math.max(-net, 0);
    }
    if (current > 0 && !size) out.episodes++;
    out.executed += pending;
    pending = 0;
    size = current;
    time = t;
    out.published.push([t, current]);
  }
  out.final = size ?? 0;
  return out;
}

/** The reader's own path: one size every 20 ms, ending at 10 like the others. */
export function customHistory(sizes: number[]): Change[] {
  const path = sizes.slice(0, 9).map((size, i) => ({ t: i * 20, size }));
  return [...path, { t: path.length * 20, size: 10 }];
}
