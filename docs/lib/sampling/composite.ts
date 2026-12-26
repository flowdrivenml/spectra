// Composition over the Operator contract. Not registered: an illustration of
// the composite-rules page.
import type { Decision, Operator, Params } from "./types";

const part = (params: Params, prefix: string): Params =>
  Object.fromEntries(
    Object.entries(params)
      .filter(([key]) => key.startsWith(prefix))
      .map(([key, value]) => [key.slice(prefix.length), value]),
  );

const progress = (d: Decision) =>
  d.value === null || !d.threshold ? null : Math.abs(d.value / d.threshold);

/**
 * Close when either child closes; both are then reset. Children see every
 * event. The reported statistic is the larger of the two |value| / threshold
 * ratios, against a threshold of 1. Parameters are prefixed "a_" and "b_".
 */
export function anyOf<A, B>(
  a: Operator<A>,
  b: Operator<B>,
  example: Operator["example"] = { events: [], params: {}, closes: [] },
): Operator<{ a: A; b: B }> {
  const both = (x: string | null | undefined, y: string | null | undefined) =>
    [x && `${a.id}: ${x}`, y && `${b.id}: ${y}`].filter(Boolean).join("; ");
  const prefixed = (child: Operator, prefix: string) =>
    child.params.map((p) => ({ ...p, key: prefix + p.key }));

  return {
    id: `any-of(${a.id},${b.id})`,
    name: `${a.name} or ${b.name}`,
    category: "User defined",
    summary: "Closes when either child rule closes.",
    inputs: [...new Set([...a.inputs, ...b.inputs])],
    provenance: "User-defined methodology",
    docs: "/features/sampling/composite-rules/",
    statistic: "Progress to the nearer threshold",
    params: [...prefixed(a, "a_"), ...prefixed(b, "b_")],
    init: (params) => ({
      a: a.init(part(params, "a_")),
      b: b.init(part(params, "b_")),
    }),
    before(state, event, params, market) {
      // Both are always called: `before` may update state.
      const x = a.before?.(state.a, event, part(params, "a_"), market);
      const y = b.before?.(state.b, event, part(params, "b_"), market);
      return both(x, y) || null;
    },
    step(state, event, params, market) {
      const x = a.step(state.a, event, part(params, "a_"), market);
      const y = b.step(state.b, event, part(params, "b_"), market);
      const ratios = [progress(x), progress(y)].filter((r) => r !== null);
      return {
        value: ratios.length ? Math.max(...ratios) : null,
        threshold: ratios.length ? 1 : null,
        close: both(x.close, y.close) || undefined,
        // An event is left out only if neither child wants it.
        include: x.include === false && y.include === false ? false : undefined,
        detail: {
          [a.id]: x.value ?? "undefined",
          [b.id]: y.value ?? "undefined",
        },
      };
    },
    reset(state, params) {
      a.reset(state.a, part(params, "a_"));
      b.reset(state.b, part(params, "b_"));
    },
    invalidate(state, params) {
      a.invalidate(state.a, part(params, "a_"));
      b.invalidate(state.b, part(params, "b_"));
    },
    example,
  };
}
