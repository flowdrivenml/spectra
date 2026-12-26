import type { Demo } from "../types";
import { demos as execution } from "./support-execution";
import { demos as structure } from "./support-structure";
import { demos as zones } from "./support-zones";

export const demos: Demo[] = [...execution, ...structure, ...zones];
