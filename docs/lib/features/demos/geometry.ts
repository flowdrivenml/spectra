import type { Demo } from "../types";
import { crossDemos } from "./geometry-cross";
import { derivativeDemos } from "./geometry-derivatives";
import { clockDemos } from "./geometry-clocks";
import { distanceDemos } from "./geometry-distances";
import { recurrenceDemos } from "./geometry-recurrence";

export const demos: Demo[] = [
  ...clockDemos,
  ...distanceDemos,
  ...recurrenceDemos,
  ...crossDemos,
  ...derivativeDemos,
];
