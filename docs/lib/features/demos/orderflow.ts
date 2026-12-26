import type { Demo } from "../types";
import { flowDemos } from "./orderflow-flow";
import { structuralDemos } from "./orderflow-structural";

export const demos: Demo[] = [...structuralDemos, ...flowDemos];
