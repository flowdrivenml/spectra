import type { Trade } from "@/data/synthetic";

export type Clock = "time" | "tick" | "volume" | "dollar" | "imbalance";

export type Step = {
  /** Value accumulated in the open bar, including this trade. */
  value: number;
  threshold: number;
  closes: boolean;
};

export type ImbalanceParams = {
  halfLifeBars: number;
  halfLifeTicks: number;
  initialTicks: number;
  initialMean: number;
  minTicks: number;
};

const weight = (halfLife: number) => 1 - 2 ** (-1 / halfLife);

/** Fixed-threshold clocks. A trade that crosses stays whole in its bar. */
export function fixedClock(
  trades: Trade[],
  clock: Exclude<Clock, "imbalance">,
  threshold: number,
): Step[] {
  let value = 0;
  return trades.map((trade, i) => {
    if (clock === "time") {
      const slot = Math.floor(trade.t / threshold);
      const nextSlot =
        i + 1 < trades.length ? Math.floor(trades[i + 1].t / threshold) : slot;
      return {
        value: trade.t - slot * threshold,
        threshold,
        closes: nextSlot !== slot,
      };
    }
    value +=
      clock === "tick"
        ? 1
        : clock === "volume"
          ? trade.qty
          : trade.qty * trade.price;
    const step = { value, threshold, closes: value >= threshold };
    if (step.closes) value = 0;
    return step;
  });
}

/**
 * Tick imbalance bars with the tick rule and a threshold frozen at bar open:
 * tau = max(1, E[T] * |E[b]|). Trades before the first price change carry no
 * tick sign and are skipped.
 */
export function imbalanceClock(trades: Trade[], p: ImbalanceParams): Step[] {
  const barWeight = weight(p.halfLifeBars);
  const tickWeight = weight(p.halfLifeTicks);
  let expectedTicks = p.initialTicks;
  let mean = p.initialMean;
  let sign = 0;
  let previous: number | undefined;
  let ticks = 0;
  let theta = 0;
  let threshold = Math.max(1, expectedTicks * Math.abs(mean));
  return trades.map((trade) => {
    if (previous !== undefined && trade.price !== previous)
      sign = trade.price > previous ? 1 : -1;
    previous = trade.price;
    if (sign === 0) return { value: 0, threshold, closes: false };
    ticks += 1;
    theta += sign;
    mean = (1 - tickWeight) * mean + tickWeight * sign;
    const closes = ticks >= p.minTicks && Math.abs(theta) >= threshold;
    const step = { value: theta, threshold, closes };
    if (closes) {
      expectedTicks = (1 - barWeight) * expectedTicks + barWeight * ticks;
      threshold = Math.max(1, expectedTicks * Math.abs(mean));
      ticks = 0;
      theta = 0;
    }
    return step;
  });
}
