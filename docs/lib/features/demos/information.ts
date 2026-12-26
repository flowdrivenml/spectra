import type { Demo } from "../types";
import { entropyDemos } from "./information-entropy";
import { statisticsDemos } from "./information-statistics";

export const demos: Demo[] = [...entropyDemos, ...statisticsDemos];
