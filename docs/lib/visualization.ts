// Illustrative market streams and their reconstruction, shared by every
// experimental visualization. Invented data: nothing here is an observation.
// The generator holds a full book; a viewer sees only the published events.

export const LOW = 80;
export const HIGH = 120;
export const LEVELS = HIGH - LOW + 1;
/** One step is one second of illustrative time. */
export const STEPS = 120;
/** Levels published beyond each best price. */
export const COVER = 8;

export type Side = "bid" | "ask";
export type Aggressor = "buy" | "sell";
export type VizEvent =
  | { t: number; kind: "coverage"; lo: number; hi: number }
  | { t: number; kind: "level"; side: Side; price: number; size: number }
  | { t: number; kind: "trade"; side: Aggressor; price: number; size: number }
  | { t: number; kind: "gap" }
  | { t: number; kind: "resync" };

export const scenarios = {
  regime: "Regime transitions",
  replenish: "Rapid replenishment",
  pressure: "Persistent aggressive buying",
  withdrawal: "Liquidity withdrawal, fast move on little volume",
  churn: "Busy book, stagnant volume, no price movement",
  cycle: "Repeating structural pattern",
  gap: "Feed interruption",
  "twin-persistent": "Twin A: level held all along",
  "twin-churn": "Twin B: same final book, different history",
} as const;
export type ScenarioId = keyof typeof scenarios;

export type Injection = {
  step: number;
  kind: "buy" | "sell" | "pull-bid" | "pull-ask";
  size: number;
};
export type Params = {
  scenario: ScenarioId;
  /** Multiplies aggressive trade size. */
  aggression: number;
  /** Multiplies resting liquidity. */
  resting: number;
  /** Fraction of consumed size restored; null keeps the scenario's own. */
  response: number | null;
  injections: Injection[];
};
export const defaultParams = (scenario: ScenarioId = "regime"): Params => ({
  scenario,
  aggression: 1,
  resting: 1,
  response: null,
  injections: [],
});

function random(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let v = Math.imul(a ^ (a >>> 15), 1 | a);
    v = (v + Math.imul(v ^ (v >>> 7), 61 | v)) ^ v;
    return ((v ^ (v >>> 14)) >>> 0) / 4294967296;
  };
}

type Plan = {
  buy: number;
  sell: number;
  refill: number;
  churn: number;
  pullAsk: number;
  pullBid: number;
  /** Fraction of churned quantity not put back: the visible depth declines. */
  bleed: number;
};

function plan(id: ScenarioId, s: number, r: () => number): Plan {
  const u = [r(), r(), r(), r()];
  const calm: Plan = {
    buy: u[0] < 0.55 ? Math.ceil(u[1] * 6) : 0,
    sell: u[2] < 0.55 ? Math.ceil(u[3] * 6) : 0,
    refill: 0.8,
    churn: 2,
    pullAsk: 0,
    pullBid: 0,
    bleed: 0,
  };
  switch (id) {
    case "replenish":
      return { ...calm, buy: 8 + Math.round(u[1] * 6), sell: 0, refill: 1 };
    case "pressure":
      return s < 20
        ? calm
        : { ...calm, buy: 4 + Math.round(u[1] * 4), sell: 0, refill: 0.6 };
    case "withdrawal":
      return s >= 55 && s < 70
        ? { ...calm, buy: s % 3 === 0 ? 2 : 0, sell: 0, pullAsk: 0.85 }
        : calm;
    case "churn": {
      if (s < 50) return calm;
      const ramp = Math.min(30, s - 49);
      return {
        ...calm,
        buy: s % 4 === 0 ? 1 : 0,
        sell: s % 4 === 2 ? 1 : 0,
        churn: 2 + ramp,
        bleed: 0.12,
        refill: 1,
      };
    }
    case "cycle": {
      const up = s % 24 < 12;
      return {
        ...calm,
        buy: (up ? 6 : 0) + (s % 8 === 0 ? 3 : 0),
        sell: (up ? 0 : 6) + (s % 8 === 4 ? 3 : 0),
        refill: 0.45,
        churn: 1,
      };
    }
    case "regime":
      if (s < 40) return calm;
      if (s < 75)
        return {
          ...calm,
          buy: 4 + Math.round(u[1] * 5),
          sell: 0,
          refill: 0.55,
        };
      return {
        ...calm,
        buy: u[0] < 0.5 ? Math.round(u[1] * 24) : 0,
        sell: u[0] >= 0.5 ? Math.round(u[3] * 24) : 0,
        churn: 8,
        refill: 0.3,
      };
    case "twin-persistent":
    case "twin-churn":
      return {
        ...calm,
        buy: s < 110 && s % 6 === 0 ? 3 : 0,
        sell: s < 110 && s % 6 === 3 ? 3 : 0,
        refill: 1,
        churn: id === "twin-churn" ? 6 : 1,
      };
    default:
      return calm;
  }
}

/** The book both twins must end on. */
const twinSize = (price: number) =>
  price === 103 ? 40 : 10 + ((price * 7) % 9);

export function generate(params: Params): VizEvent[] {
  const { scenario, aggression, resting } = params;
  const twin = scenario.startsWith("twin");
  const gap = scenario === "gap" ? [45, 60] : null;
  const scale = (q: number) => Math.max(0, Math.round(q * resting));
  const events: VizEvent[] = [];
  const size = new Array<number>(LEVELS).fill(0);
  // Levels at or above `ask` are offers; levels below are bids.
  let ask = 100;
  const at = (p: number) => p - LOW;
  const init = random(7);
  for (let p = LOW; p <= HIGH; p++)
    size[at(p)] = scale(twin ? twinSize(p) : 10 + Math.floor(init() * 10));
  // Holes in the opening book: observed and empty, unlike unobserved prices.
  if (!twin) for (const p of [96, 105, 106]) size[at(p)] = 0;
  if (scenario === "twin-churn") size[at(103)] = 0;
  if (scenario === "twin-churn") size[at(106)] = scale(40);

  const sent = new Array<number | null>(LEVELS).fill(null);
  let lo = 0;
  let hi = -1;
  let clock = 0;
  let muted = false;
  const stamp = () => (clock += 0.001);
  const bestBid = () => {
    for (let p = ask - 1; p >= LOW; p--) if (size[at(p)] > 0) return p;
    return ask - 1;
  };
  const bestAsk = () => {
    for (let p = ask; p <= HIGH; p++) if (size[at(p)] > 0) return p;
    return ask;
  };
  const publish = () => {
    if (muted) return;
    const nextLo = Math.max(LOW, bestBid() - COVER);
    const nextHi = Math.min(HIGH, bestAsk() + COVER);
    if (nextLo !== lo || nextHi !== hi) {
      for (let p = LOW; p <= HIGH; p++)
        if (p < nextLo || p > nextHi) sent[at(p)] = null;
      lo = nextLo;
      hi = nextHi;
      events.push({ t: stamp(), kind: "coverage", lo, hi });
    }
    for (let p = lo; p <= hi; p++)
      if (sent[at(p)] !== size[at(p)]) {
        sent[at(p)] = size[at(p)];
        const side = p < ask ? "bid" : "ask";
        events.push({
          t: stamp(),
          kind: "level",
          side,
          price: p,
          size: size[at(p)],
        });
      }
  };

  const owed: { price: number; side: Side; size: number }[] = [];
  const hit = (side: Aggressor, quantity: number, refill: number) => {
    let left = quantity;
    while (left > 0) {
      const price = side === "buy" ? bestAsk() : bestBid();
      // The demonstration keeps a margin so the market stays on its axis.
      if (price > HIGH - 4 || price < LOW + 4 || size[at(price)] <= 0) return;
      const fill = Math.min(left, size[at(price)], 9);
      left -= fill;
      size[at(price)] -= fill;
      if (!muted)
        events.push({ t: stamp(), kind: "trade", side, price, size: fill });
      owed.push({
        price,
        side: side === "buy" ? "ask" : "bid",
        size: Math.round(fill * refill),
      });
      publish();
      if (size[at(price)] === 0) {
        if (side === "buy") {
          ask = price + 1;
        } else ask = price;
      }
    }
  };
  /** Bids step up, or offers step down, when a wide gap opens. */
  const close = (r: () => number) => {
    const a = bestAsk();
    const b = bestBid();
    if (a - b <= 1) return;
    const q = scale(4 + Math.floor(r() * 8));
    if (r() < 0.5) {
      size[at(a - 1)] = q;
      ask = a - 1;
    } else {
      size[at(b + 1)] = q;
      ask = b + 2;
    }
    publish();
  };

  for (let s = 0; s < STEPS; s++) {
    clock = s;
    const r = random(1009 * (s + 1) + (scenario === "twin-churn" ? 5 : 0));
    const p = plan(scenario, s, r);
    if (gap && s === gap[0]) {
      events.push({ t: stamp(), kind: "gap" });
      muted = true;
    }
    if (gap && s === gap[1]) {
      muted = false;
      sent.fill(null);
      lo = 0;
      hi = -1;
      events.push({ t: stamp(), kind: "resync" });
    }
    publish();
    const refill = params.response ?? p.refill;
    // Replenishment owed from the previous step.
    for (const o of owed.splice(0)) {
      const stillThere = o.side === "ask" ? o.price >= ask : o.price < ask;
      if (stillThere && o.size > 0) size[at(o.price)] += o.size;
    }
    publish();
    for (let i = 0; i < p.churn; i++) {
      const offer = r() < 0.5;
      // A bleeding book thins behind the best prices, which therefore hold.
      const first = p.bleed ? 1 : 0;
      const price = offer
        ? bestAsk() + first + Math.floor(r() * 6)
        : bestBid() - first - Math.floor(r() * 6);
      if (price < LOW || price > HIGH) continue;
      const q = Math.min(size[at(price)], 1 + Math.floor(r() * 5));
      size[at(price)] -= q;
      publish();
      size[at(price)] += r() < p.bleed ? 0 : q;
      publish();
    }
    for (const [pull, offer] of [
      [p.pullAsk, true],
      [p.pullBid, false],
    ] as const) {
      if (!pull) continue;
      const best = offer ? bestAsk() : bestBid();
      size[at(best)] = Math.floor(size[at(best)] * (1 - pull));
      size[at(best)] = size[at(best)] < 2 ? 0 : size[at(best)];
      if (offer && size[at(best)] === 0) ask = Math.min(HIGH - 4, best + 1);
      publish();
    }
    hit("buy", Math.round(p.buy * aggression), refill);
    hit("sell", Math.round(p.sell * aggression), refill);
    for (const inj of params.injections.filter((i) => i.step === s)) {
      if (inj.kind === "buy") hit("buy", inj.size, refill);
      else if (inj.kind === "sell") hit("sell", inj.size, refill);
      else {
        let left = inj.size;
        const offer = inj.kind === "pull-ask";
        const start = offer ? bestAsk() : bestBid();
        for (
          let q = start;
          left > 0 && q > LOW + 3 && q < HIGH - 3;
          q += offer ? 1 : -1
        ) {
          const take = Math.min(left, size[at(q)]);
          size[at(q)] -= take;
          left -= take;
          if (size[at(q)] === 0) ask = offer ? q + 1 : q;
          publish();
        }
      }
    }
    close(r);
    // Thin levels far from the touch are restored slowly.
    for (let i = 0; i < 2; i++) {
      const offset = 1 + Math.floor(r() * 9);
      const price = r() < 0.5 ? bestAsk() + offset : bestBid() - offset;
      // Twin B keeps 103 to its own short-lived script until the wall arrives.
      const scripted = scenario === "twin-churn" && price === 103 && s < 104;
      if (
        !scripted &&
        price >= LOW &&
        price <= HIGH &&
        size[at(price)] < 6 * resting
      )
        size[at(price)] += scale(3 + Math.floor(r() * 6));
    }
    publish();
    // Twin scripts: distinct histories, one common final book.
    if (scenario === "twin-churn" && s < 104 && (s % 9 === 2 || s % 9 === 5)) {
      size[at(103)] = s % 9 === 2 ? scale(3) : 0;
      publish();
    }
    if (scenario === "twin-churn" && s === 104) {
      size[at(106)] = scale(twinSize(106));
      size[at(103)] = scale(40);
      publish();
    }
    if (twin && s >= STEPS - 6) {
      ask = 100;
      for (let q = LOW; q <= HIGH; q++) size[at(q)] = scale(twinSize(q));
      publish();
    }
  }
  return events;
}

export type Frame = {
  step: number;
  /** False while the feed is interrupted: the book is unknown, not empty. */
  valid: boolean;
  /** Displayed size by price index; null is unobserved, 0 is observed empty. */
  depth: (number | null)[];
  side: (Side | null)[];
  bestBid: number | null;
  bestAsk: number | null;
  mid: number | null;
  /** Flows within this step, by price index. */
  buy: number[];
  sell: number[];
  added: number[];
  consumed: number[];
  withdrawn: number[];
  replenished: number[];
  /** Depth that appeared or vanished because coverage moved, not the market. */
  entered: number;
  exited: number;
  updates: number;
  trades: { side: Aggressor; price: number; size: number }[];
};

export type Ending = "open" | "depleted" | "censored-coverage" | "censored-gap";
/** A spell during which a price level was observed to hold size. Not an order. */
export type Episode = {
  price: number;
  side: Side;
  birth: number;
  last: number;
  /** True when the level already held size when first seen. */
  unknownStart: boolean;
  end: Ending;
  max: number;
  /** Displayed quantity summed over steps (quantity-seconds). */
  integral: number;
  updates: number;
  executed: number;
  replenished: number;
};

const zeros = () => new Array<number>(LEVELS).fill(0);

/** Rebuild state using only events up to and including step `upTo`. */
export function replay(events: VizEvent[], upTo = STEPS - 1) {
  const frames: Frame[] = [];
  const episodes: Episode[] = [];
  const open = new Map<number, Episode>();
  const depth = new Array<number | null>(LEVELS).fill(null);
  const side = new Array<Side | null>(LEVELS).fill(null);
  const unmatched = zeros();
  const deficit = zeros();
  let lo = 0;
  let hi = -1;
  let valid = true;
  let next = 0;
  const finish = (i: number, end: Ending) => {
    const e = open.get(i);
    if (!e) return;
    e.end = end;
    open.delete(i);
  };
  const forget = (i: number) => {
    depth[i] = null;
    side[i] = null;
    unmatched[i] = 0;
    deficit[i] = 0;
  };
  for (let step = 0; step <= Math.min(upTo, STEPS - 1); step++) {
    const f: Frame = {
      step,
      valid: true,
      depth: [],
      side: [],
      bestBid: null,
      bestAsk: null,
      mid: null,
      buy: zeros(),
      sell: zeros(),
      added: zeros(),
      consumed: zeros(),
      withdrawn: zeros(),
      replenished: zeros(),
      entered: 0,
      exited: 0,
      updates: 0,
      trades: [],
    };
    for (; next < events.length && events[next].t < step + 1; next++) {
      const e = events[next];
      if (e.kind === "gap") {
        valid = false;
        for (let i = 0; i < LEVELS; i++) {
          finish(i, "censored-gap");
          f.exited += depth[i] ?? 0;
          forget(i);
        }
        lo = 0;
        hi = -1;
      } else if (e.kind === "resync") valid = true;
      else if (e.kind === "coverage") {
        lo = e.lo;
        hi = e.hi;
        for (let i = 0; i < LEVELS; i++) {
          const price = LOW + i;
          if ((price < lo || price > hi) && depth[i] !== null) {
            finish(i, "censored-coverage");
            f.exited += depth[i]!;
            forget(i);
          }
        }
      } else if (e.kind === "trade") {
        const i = e.price - LOW;
        (e.side === "buy" ? f.buy : f.sell)[i] += e.size;
        unmatched[i] += e.size;
        f.trades.push({ side: e.side, price: e.price, size: e.size });
        const ep = open.get(i);
        if (ep) ep.executed += e.size;
      } else {
        const i = e.price - LOW;
        const old = depth[i];
        if (old === null) {
          f.entered += e.size;
        } else {
          f.updates++;
          const change = e.size - old;
          if (change > 0) {
            f.added[i] += change;
            const back = Math.min(change, deficit[i]);
            deficit[i] -= back;
            f.replenished[i] += back;
            const ep = open.get(i);
            if (ep) ep.replenished += back;
          } else {
            const eaten = Math.min(-change, unmatched[i]);
            unmatched[i] -= eaten;
            deficit[i] += eaten;
            f.consumed[i] += eaten;
            f.withdrawn[i] += -change - eaten;
          }
        }
        depth[i] = e.size;
        side[i] = e.side;
        if (e.size === 0) finish(i, "depleted");
        else {
          let ep = open.get(i);
          if (ep && ep.side !== e.side) {
            finish(i, "depleted");
            ep = undefined;
          }
          if (!ep) {
            ep = {
              price: e.price,
              side: e.side,
              birth: step,
              last: step,
              unknownStart: old === null,
              end: "open",
              max: 0,
              integral: 0,
              updates: 0,
              executed: f.buy[i] + f.sell[i],
              replenished: 0,
            };
            open.set(i, ep);
            episodes.push(ep);
          }
          ep.max = Math.max(ep.max, e.size);
          ep.updates++;
          ep.last = step;
        }
      }
    }
    for (const [i, ep] of open) {
      ep.last = step;
      ep.integral += depth[i] ?? 0;
    }
    f.valid = valid;
    f.depth = [...depth];
    f.side = [...side];
    for (let i = 0; i < LEVELS; i++) {
      if (!depth[i]) continue;
      if (side[i] === "bid") f.bestBid = LOW + i;
      else if (f.bestAsk === null) f.bestAsk = LOW + i;
    }
    if (f.bestBid !== null && f.bestAsk !== null)
      f.mid = (f.bestBid + f.bestAsk) / 2;
    frames.push(f);
  }
  return { frames, episodes };
}

export type Market = ReturnType<typeof replay>;
export const market = (params: Params, upTo = STEPS - 1) =>
  replay(generate(params), upTo);
