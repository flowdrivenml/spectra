// Spatial and liquidity demonstrations (families spatial and liquidity).
import type { Demo } from "../types";
import { liquidityDemos } from "./spatial-liquidity";
import { profileDemos } from "./spatial-profile";
import { levelDemos } from "./spatial-level";

export const demos: Demo[] = [
  ...profileDemos,
  ...levelDemos,
  ...liquidityDemos,
];
