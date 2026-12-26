import type { Demo } from "../types";
import { demos as book } from "./support-structure-book";
import { demos as absorption } from "./support-structure-absorption";
import { demos as levels } from "./support-structure-levels";
import { demos as geometry } from "./support-structure-geometry";

export const demos: Demo[] = [...book, ...absorption, ...levels, ...geometry];
