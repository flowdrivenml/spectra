// Adding a sampling rule: export it from a file in ./operators, list that file
// here, write its page, and give it a hand-checked example. Nothing else.
import type { Operator } from "./types";
import { standard } from "./operators/standard";
import { imbalance } from "./operators/imbalance";
import { runs } from "./operators/run";
import { price } from "./operators/price";
import { absorption } from "./operators/absorption";
import { generalized } from "./operators/generalized";
import { experimental } from "./operators/experimental";

export const operators: Operator[] = [
  ...standard,
  ...imbalance,
  ...runs,
  ...price,
  ...absorption,
  ...generalized,
  ...experimental,
];

export function operator(id: string) {
  const found = operators.find((o) => o.id === id);
  if (!found) throw Error("Unknown sampling operator " + id);
  return found;
}
