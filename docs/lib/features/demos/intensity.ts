// Demonstrations of the intensity and execution-pattern families.
import type { Demo } from "../types";
import { bookDemos } from "./intensity-book";
import { patternDemos } from "./intensity-patterns";
import { rateDemos } from "./intensity-rates";

export const demos: Demo[] = [...rateDemos, ...bookDemos, ...patternDemos];
