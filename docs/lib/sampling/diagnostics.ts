import type { Bar } from "./types";

const mean = (v: number[]) =>
  v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;

export function diagnostics(bars: Bar[]) {
  const durations = bars.map((b) => b.availableTime - b.openTime);
  const sorted = [...durations].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  const average = mean(durations);
  return {
    completed: bars.length,
    meanDuration: average,
    medianDuration: !sorted.length
      ? null
      : sorted.length % 2
        ? sorted[middle]
        : (sorted[middle - 1] + sorted[middle]) / 2,
    /** Population standard deviation divided by the mean. */
    dispersion: average
      ? Math.sqrt(mean(durations.map((d) => (d - average) ** 2))!) / average
      : null,
    meanTrades: mean(bars.map((b) => b.trades)),
    meanNotional: mean(bars.map((b) => b.notional)),
    meanOvershoot: mean(
      bars.flatMap((b) => (b.overshoot === null ? [] : [b.overshoot])),
    ),
  };
}
