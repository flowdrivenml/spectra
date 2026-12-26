/**
 * Illustrative latency sample: a lognormal body with occasional stalls.
 * Generated from a fixed seed. Nothing here was measured.
 */
function mulberry32(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Latencies in microseconds. A larger stall share only turns more events into stalls. */
export function latencySample(n: number, stallShare: number, stallUs: number) {
  const random = mulberry32(20260101);
  return Array.from({ length: n }, () => {
    const u = 1 - random();
    const v = random();
    const normal = Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
    const stalled = random() < stallShare;
    const jitter = 0.5 + random();
    return 4 * Math.exp(0.35 * normal) + (stalled ? stallUs * jitter : 0);
  });
}
