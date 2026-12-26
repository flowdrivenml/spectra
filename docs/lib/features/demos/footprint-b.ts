import type { Demo } from "../types";
import { gridDemos } from "./footprint-b-grid";
import { streamDemos } from "./footprint-b-stream";

export const demos: Demo[] = [...gridDemos, ...streamDemos];
