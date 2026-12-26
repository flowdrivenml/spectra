import { expect, test } from "@playwright/test";
import { arrange } from "../components/diagrams/layout";
import {
  DRAWN,
  describe,
  strategies,
  type StrategyId,
} from "../lib/execution-strategies";

const ids = Object.keys(strategies) as StrategyId[];

test("every strategy, partitioning and worker count draws", () => {
  for (const id of ids)
    for (const partition of strategies[id].partitions)
      for (let workers = 1; workers <= 8; workers++) {
        const view = describe(id, workers, partition);
        expect(view.partition).toBe(partition);
        expect(view.count).toBe(id === "S0" ? 1 : workers);
        const owners = Object.values(view.nodes).filter((n) => n.tag);
        expect(owners).toHaveLength(Math.min(view.count, DRAWN));
        const { placed, routes } = arrange(view.nodes, view.edges);
        routes.forEach((route, i) =>
          route.points.slice(1).forEach((b, j) => {
            const a = route.points[j];
            for (const [name, box] of Object.entries(placed)) {
              if (view.edges[i].slice(0, 2).includes(name)) continue;
              const hit =
                Math.max(a.x, b.x) > box.x &&
                Math.min(a.x, b.x) < box.x + box.w &&
                Math.max(a.y, b.y) > box.y &&
                Math.min(a.y, b.y) < box.y + box.h;
              expect(hit, `${id} ${partition} ${workers} ${name}`).toBe(false);
            }
          }),
        );
      }
});

test("only independent workers avoid boundaries", () => {
  const dashed = (id: StrategyId, partition: string) =>
    describe(id, 3, partition).edges.filter((e) => e[3]).length;
  expect(dashed("S0", "none")).toBe(0);
  expect(dashed("S1", "instrument")).toBe(0);
  expect(dashed("S1", "instrument and time range")).toBe(3);
  expect(dashed("S4", "instrument")).toBe(6);
});

test("an unavailable partitioning falls back to the strategy's own", () => {
  expect(describe("S3", 2, "instrument").partition).toBe("parameter");
});
