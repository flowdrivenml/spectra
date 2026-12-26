// Deterministic, invented streams for sampling demonstrations. Not recordings.
import type { Level, MarketEvent, Venue } from "@/lib/sampling/types";
import { random } from "./synthetic";

export const scenarios = {
  mixed: "Mixed regimes",
  balanced: "Balanced flow",
  trend: "Persistent directional trading",
  burst: "Sudden activity increase",
  block: "Large individual trade",
  withdrawal: "Liquidity withdrawal and recovery",
  churn: "Repeated trading at one price",
  gap: "Feed interruption",
  divergence: "Cross-venue divergence",
} as const;
export type ScenarioId = keyof typeof scenarios;

/**
 * Trades, five-level books and timer ticks on venue A. Every trade follows a
 * book that shows the liquidity it met. "divergence" adds venue B.
 */
export function stream(id: ScenarioId, length = 240, seed = 11): MarketEvent[] {
  const next = random(seed);
  const events: MarketEvent[] = [];
  let t = 0;
  let mid = 1000; // best bid; the ask is mid + spread
  let timer = 1000;
  const book = (venue: Venue, bid: number, spread: number, scale: number) => {
    const side = (best: number, direction: number): Level[] =>
      [0, 1, 2, 3, 4].map((i) => [
        best + direction * i,
        1 + Math.floor((4 + next() * 16 + i * 3) * scale),
      ]);
    events.push({
      kind: "book",
      t,
      venue,
      bids: side(bid, -1),
      asks: side(bid + spread, 1),
    });
  };
  for (let i = 0; i < length; i++) {
    const phase = i / length;
    const middle = phase > 0.35 && phase < 0.65;
    let bias = 0.5;
    let pace = 500;
    let size = 8;
    let spread = 1;
    let depth = 1;
    let move = 0.3;
    if (id === "mixed") {
      const regime = Math.floor(i / 40) % 4;
      bias = [0.5, 0.76, 0.5, 0.26][regime];
      pace = regime % 2 ? 120 : 600;
      size = regime % 2 ? 18 : 8;
    }
    if (id === "trend") bias = 0.82;
    if (id === "burst" && middle) [pace, size] = [40, 20];
    if (id === "withdrawal" && middle) {
      depth = phase < 0.5 ? 0.15 : 0.15 + (phase - 0.5) * 5;
      spread = phase < 0.5 ? 4 : 2;
    }
    if (id === "churn") move = 0;
    if (id === "divergence") move = 0.25;
    t += 1 + Math.floor(-Math.log(1 - next()) * pace);
    while (timer < t) {
      events.push({ kind: "timer", t: timer });
      timer += 1000;
    }
    if (id === "gap" && i === Math.floor(length / 2)) {
      events.push({ kind: "gap", t });
      t += 8000;
      mid += 12;
      timer = Math.ceil(t / 1000) * 1000;
    }
    const side = next() < bias ? 1 : -1;
    if (next() < move) mid += side;
    book("A", mid, spread, depth);
    if (id === "divergence") {
      // Venue B leads during the middle of the window.
      book("B", mid + (middle ? Math.round(3 * next() + 1) : 0), 1, 1);
    }
    let qty = 1 + Math.floor(next() * next() * size);
    if (id === "block" && i === Math.floor(length / 2)) qty = 400;
    events.push({
      kind: "trade",
      t,
      venue: "A",
      price: side === 1 ? mid + spread : mid,
      qty,
      side,
    });
  }
  return events;
}
