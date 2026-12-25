/** A node together with everything upstream (or downstream) of it. */
export function closure(
  edges: readonly (readonly [string, string, ...unknown[]])[],
  start: string,
  upstream: boolean,
) {
  const seen = new Set<string>(start ? [start] : []);
  // Sets iterate over entries added during the loop, so this is a traversal.
  for (const id of seen)
    for (const [from, to] of edges)
      if ((upstream ? to : from) === id) seen.add(upstream ? from : to);
  return seen;
}
