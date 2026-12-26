// Synthetic scenario and measures behind the multi-venue laboratory.
// Everything here is invented data for demonstration.
import {
  disagreement,
  eligible,
  venueNames,
  type VenueId,
} from "./features/multistream";
import {
  median,
  profile,
  runRule,
  rule,
  type MvEvent,
  type Params,
} from "./multi-venue";

export const labVenues = [
  venueNames.binance,
  venueNames.bybit,
  venueNames.okx,
  "Venue D",
  "Venue E",
];

export type Scenario = {
  venues: number;
  /** Venues the reader removed from the group. */
  disabled: string[];
  /** Extra feed delay of the first venue. */
  delayMs: number;
  /** Price offset of the second venue during one episode. */
  divergenceBps: number;
  /** Buy bias of the first venue; the second receives the opposite. */
  imbalance: number;
  /** Share of displayed liquidity held by the first venue. */
  concentration: number;
  missing: string;
  stale: string;
};

export const baseScenario: Scenario = {
  venues: 3,
  disabled: [],
  delayMs: 0,
  divergenceBps: 25,
  imbalance: 0.6,
  concentration: 0.4,
  missing: "",
  stale: "",
};

export const STEPS = 100;
export const DT = 100;

export const members = (s: Scenario) =>
  labVenues.slice(0, s.venues).filter((v) => !s.disabled.includes(v));

/** A small seeded generator, so that every run draws the same stream. */
function random(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const cents = (x: number) => Math.round(x * 100) / 100;

/**
 * Ten seconds in receipt order. Scripted episodes: the price leader changes
 * from the first venue to the second at step 48, the second venue diverges
 * (steps 20-35), liquidity is withdrawn (45-52), then aggressive selling meets
 * replenished bids (60-80).
 */
export function generate(s: Scenario): MvEvent[] {
  const out: { event: MvEvent; rank: number; n: number }[] = [];
  const latentRandom = random(7);
  // Common price path; frozen while the selling is absorbed.
  const path: number[] = [];
  let latent = 100;
  for (let step = 0; step < STEPS; step++) {
    const move = step % 6 ? 0 : latentRandom() < 0.45 ? -0.03 : 0.03;
    if (step < 60 || step >= 80) latent = cents(latent + move);
    path.push(latent);
  }
  const streams = labVenues.map((_, i) => random(100 + i));
  const active = new Set(members(s));
  for (let step = 0; step < STEPS; step++) {
    const absorbing = step >= 60 && step < 80;
    for (let i = 0; i < s.venues; i++) {
      const venue = labVenues[i];
      const r = streams[i];
      const [size, pick, qtyDraw, sideDraw] = [r(), r(), r(), r()];
      if (!active.has(venue)) continue;
      const t = step * DT + i * 3 + (i === 0 ? s.delayMs : 0);
      const push = (event: MvEvent) =>
        out.push({ event, rank: i, n: out.length });
      if (s.missing === venue && step >= 30 && step < 60) {
        if (step === 30) push({ t, venue, kind: "gap" });
        continue;
      }
      if (s.stale === venue && step >= 40) continue;
      const offset =
        i === 1 && step >= 20 && step < 35 ? s.divergenceBps / 1e2 : 0;
      // The first venue moves first early on; the second one does later.
      const leader = step < 48 ? 0 : 1;
      const lag = i === leader ? 0 : i === 2 ? 3 : 2;
      const mid = cents(path[Math.max(0, step - lag)] + offset);
      const share =
        i === 0
          ? s.concentration
          : (1 - s.concentration) / Math.max(1, s.venues - 1);
      const withdrawn = step >= 45 && step < 52 && i < 2 ? 0.3 : 1;
      const depth = 300 * share * withdrawn * (0.9 + 0.2 * size);
      push({
        t,
        venue,
        kind: "quote",
        bid: cents(mid - 0.01),
        ask: cents(mid + 0.01),
        bidQty: Math.round(depth * (absorbing ? 1.4 : 1)),
        askQty: Math.round(depth),
      });
      if (pick > 0.75 && !absorbing) continue;
      const bias = i === 0 ? s.imbalance : i === 1 ? -s.imbalance : 0;
      const side = absorbing ? -1 : sideDraw < 0.5 + bias / 2 ? 1 : -1;
      const qty = Math.round((2 + 12 * qtyDraw) * (i === 0 ? 1.5 : 1));
      push({
        t: t + 1,
        venue,
        kind: "trade",
        price: cents(mid + side * 0.01),
        qty,
        side,
      });
    }
  }
  return out
    .sort((a, b) => a.event.t - b.event.t || a.rank - b.rank || a.n - b.n)
    .map((x) => x.event);
}

/** Parameters that suit the scale of the synthetic scenario. */
export const labParams: Record<string, Params> = {
  "venue-consensus": { rho: 1, rhoLow: 0.34, minFlow: 500 },
  "flow-disagreement": { high: 0.7, low: 0.3, minGross: 3000 },
  "price-convergence": { high: 15, low: 3, holdMs: 0 },
  "liquidity-migration": { theta: 0.08 },
  "cross-venue-propagation": {
    originBps: 1.5,
    confirmBps: 1,
    k: 2,
    deadlineMs: 500,
  },
  "liquidity-withdrawal": { drop: 0.5, k: 2 },
  "venue-dominance": { share: 0.6, rearm: 0.5, minTotal: 3000 },
  "distributed-absorption": {
    amount: 20000,
    minVenue: 1500,
    k: 2,
    maxMove: 3,
  },
  "market-participation": { k: 3, minVenue: 2000 },
  "consensus-breakout": { low: 99.98, high: 100.02, buffer: 0.005, k: 2 },
  "leadership-transition": {
    episodes: 3,
    share: 0.67,
    holdMs: 200,
    quietMs: 400,
    moveBps: 1,
  },
  "spatial-agreement": {
    bin: 0.05,
    high: 0.55,
    low: 0.3,
    minVenue: 2000,
    windowMs: 3000,
  },
  "multi-venue-divergence": { high: 15, low: 5 },
};

/** The parameter the laboratory calls "the threshold" of each rule. */
export const mainParam: Record<string, string> = {
  "venue-consensus": "rho",
  "flow-disagreement": "high",
  "price-convergence": "high",
  "liquidity-migration": "theta",
  "cross-venue-propagation": "k",
  "liquidity-withdrawal": "drop",
  "venue-dominance": "share",
  "distributed-absorption": "amount",
  "market-participation": "minVenue",
  "consensus-breakout": "buffer",
  "leadership-transition": "share",
  "spatial-agreement": "high",
  "multi-venue-divergence": "high",
};

export function sample(
  id: string,
  events: MvEvent[],
  venues: string[],
  params: Params = {},
  maxAgeMs = 500,
) {
  const r = rule(id);
  // A small group cannot satisfy a venue count larger than itself.
  const merged = { ...labParams[id], ...params };
  if (merged.k > venues.length) merged.k = venues.length;
  return runRule(r, events, { venues, params: merged, maxAgeMs });
}

/* ----------------------------------------------------------------------------
 * State at a cursor
 * ------------------------------------------------------------------------- */

export type Weighting = "equal" | "notional" | "liquidity" | "freshness";
export type VenueState = {
  venue: string;
  buy: number;
  sell: number;
  mid?: number;
  bidQty?: number;
  askQty?: number;
  age?: number;
  status: "ok" | "stale" | "missing";
};

/** Each venue's state using only events at or before `now`. */
export function stateAt(
  events: MvEvent[],
  venues: string[],
  now: number,
  windowMs = 2000,
  maxAgeMs = 500,
): VenueState[] {
  return venues.map((venue) => {
    const s: VenueState = { venue, buy: 0, sell: 0, status: "missing" };
    let seen: number | undefined;
    for (const e of events) {
      if (e.t > now) break;
      if (e.venue !== venue) continue;
      if (e.kind === "gap") seen = undefined;
      else if (e.kind === "quote") {
        seen = e.t;
        s.mid = (e.bid + e.ask) / 2;
        s.bidQty = e.bidQty;
        s.askQty = e.askQty;
      } else if (e.kind === "trade" && e.t > now - windowMs) {
        if (e.side === 1) s.buy += e.price * e.qty;
        else s.sell += e.price * e.qty;
      }
    }
    if (seen === undefined) {
      delete s.mid;
      delete s.bidQty;
      delete s.askQty;
      return s;
    }
    s.age = now - seen;
    s.status = s.age > maxAgeMs ? "stale" : "ok";
    return s;
  });
}

const rawWeight = (s: VenueState, w: Weighting) =>
  w === "equal"
    ? 1
    : w === "notional"
      ? s.buy + s.sell
      : w === "liquidity"
        ? (s.bidQty ?? 0) + (s.askQty ?? 0)
        : 1 / (1 + (s.age ?? 0) / 100);

/** Weights of eligible venues, renormalized to one. */
export function weightsFor(states: VenueState[], w: Weighting) {
  const used = states.filter((s) => s.status === "ok");
  const total = used.reduce((a, s) => a + rawWeight(s, w), 0);
  return new Map(
    used.map((s) => [s.venue, total > 0 ? rawWeight(s, w) / total : 0]),
  );
}

const ratio = (a: number, b: number) => (a + b > 0 ? (a - b) / (a + b) : null);

/** The same observations under four computation architectures. */
export function flowViews(
  states: VenueState[],
  target: string,
  w: Weighting = "equal",
) {
  const used = states.filter((s) => s.status === "ok");
  const pooled = (set: VenueState[]) =>
    ratio(
      set.reduce((a, s) => a + s.buy, 0),
      set.reduce((a, s) => a + s.sell, 0),
    );
  const local = new Map(states.map((s) => [s.venue, ratio(s.buy, s.sell)]));
  const weights = weightsFor(states, w);
  // A venue with no trades has no local ratio and takes no weight.
  const withRatio = used.filter((s) => local.get(s.venue) !== null);
  const mass = withRatio.reduce((a, s) => a + weights.get(s.venue)!, 0);
  return {
    local,
    pooled: pooled(used),
    averaged:
      mass > 0
        ? withRatio.reduce(
            (a, s) => a + weights.get(s.venue)! * local.get(s.venue)!,
            0,
          ) / mass
        : null,
    external: pooled(used.filter((s) => s.venue !== target)),
    disagreement: disagreement(used.map((s) => s.buy - s.sell)) ?? null,
  };
}

export type Reference = "median" | "weighted" | "leave-one-out" | "anchor";

export function referencePrice(
  states: VenueState[],
  kind: Reference,
  target: string,
  w: Weighting,
) {
  const used = states.filter((s) => s.status === "ok");
  if (!used.length) return null;
  if (kind === "anchor")
    return used.find((s) => s.venue === target)?.mid ?? null;
  if (kind === "weighted") {
    const result = eligible(
      used.map((s) => ({ venue: s.venue as VenueId, value: s.mid })),
      {
        weights: Object.fromEntries(
          used.map((s) => [s.venue, rawWeight(s, w)]),
        ),
      },
    );
    return result.valid
      ? result.used.reduce((a, u) => a + u.value * u.weight, 0)
      : null;
  }
  const set =
    kind === "leave-one-out" ? used.filter((s) => s.venue !== target) : used;
  return set.length ? median(set.map((s) => s.mid!)) : null;
}

/** Executed notional per price bin and venue, up to `now`. */
export function volumeProfiles(
  events: MvEvent[],
  venues: string[],
  now: number,
  bin = 0.05,
  windowMs = 3000,
) {
  const trades = events.flatMap((e) =>
    e.kind === "trade" && e.t <= now && e.t > now - windowMs
      ? [{ venue: e.venue, price: e.price, size: e.price * e.qty }]
      : [],
  );
  return venues.map((v) => profile(trades, v, bin));
}
