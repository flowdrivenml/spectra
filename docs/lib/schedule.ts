export type Task = { name: string; cost: number };
export type Strategy = "sequential" | "static" | "dynamic";
export type Span = {
  task: number;
  batch: number;
  worker: number;
  start: number;
  end: number;
};

/**
 * Discrete-event model. Every task consumes every batch in order. Decoding is
 * free and instantaneous; a batch is retained until all tasks finish it, and
 * at most `buffer` batches are retained, so fast tasks wait for slow ones.
 */
export function simulate(
  tasks: Task[],
  batches: number,
  workers: number,
  buffer: number,
  strategy: Strategy,
) {
  const count = strategy === "sequential" ? 1 : workers;
  const done = tasks.map(() => 0);
  const running = tasks.map(() => false);
  // Static: each task is pinned to one worker, assigned round-robin.
  const home = tasks.map((_, i) => i % count);
  const free = Array.from({ length: count }, () => true);
  const spans: Span[] = [];
  let now = 0;
  let peak = 0;
  for (;;) {
    for (let worker = 0; worker < count; worker++) {
      if (!free[worker]) continue;
      const oldest = Math.min(...done);
      const ready = tasks
        .map((_, i) => i)
        .filter(
          (i) =>
            !running[i] &&
            done[i] < batches &&
            done[i] < oldest + buffer &&
            (strategy !== "static" || home[i] === worker),
        )
        // Furthest behind first, then most expensive.
        .sort((a, b) => done[a] - done[b] || tasks[b].cost - tasks[a].cost);
      if (!ready.length) continue;
      const task = ready[0];
      running[task] = true;
      free[worker] = false;
      spans.push({
        task,
        batch: done[task],
        worker,
        start: now,
        end: now + tasks[task].cost,
      });
      peak = Math.max(peak, done[task] - oldest + 1);
    }
    const active = spans.filter((s) => s.end > now);
    if (!active.length) break;
    now = Math.min(...active.map((s) => s.end));
    for (const span of active)
      if (span.end === now) {
        running[span.task] = false;
        free[span.worker] = true;
        done[span.task] += 1;
      }
  }
  const busy = spans.reduce((sum, s) => sum + s.end - s.start, 0);
  return {
    spans,
    makespan: now,
    workers: count,
    utilization: now ? busy / (now * count) : 0,
    peak,
  };
}
