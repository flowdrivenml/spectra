// Causal state machine for price interacting with one zone. Website
// demonstration code. Every event is stamped with the observation that made it
// knowable; nothing is ever written back to an earlier observation.

export type Phase =
  "away" | "approach" | "touch" | "inside" | "beyond" | "expired";

export type ZoneEvent =
  | "approach"
  | "leave"
  | "touch"
  | "entry"
  | "penetration"
  | "rejection"
  | "acceptance"
  | "breakout candidate"
  | "false breakout"
  | "breakout confirmed"
  | "retest"
  | "role reversal confirmed"
  | "timeout";

export type ZoneConfig = {
  lower: number;
  upper: number;
  /** 1 when the zone is approached from above (support), -1 from below. */
  side: 1 | -1;
  /** Approach distance outside the near edge, ticks. */
  approach: number;
  /** Extra distance needed to leave the approach state again. */
  hysteresis: number;
  /** Distance outside the near edge that still counts as a touch. */
  touch: number;
  /** Distance back outside the near edge that confirms a rejection. */
  reject: number;
  /** Allowed overshoot past the far edge before a breakout candidate. */
  margin: number;
  /** Consecutive observations needed to accept (inside or beyond). */
  dwell: number;
  /** Observations after first contact at which an episode is abandoned. */
  timeout: number;
};

export type ZoneState = {
  phase: Phase;
  /** Current role; flips at a confirmed breakout. */
  side: 1 | -1;
  /** Completed contact episodes. */
  tests: number;
  /** True from a confirmed breakout until the first contact under the new role. */
  flipped: boolean;
  /** The open episode is the first one after a role flip. */
  retesting: boolean;
  /** Observations since first contact, consecutive inside, consecutive beyond. */
  age: number;
  inside: number;
  beyond: number;
  /** Deepest penetration past the near edge in this episode, ticks. */
  depth: number;
};

export const startZone = (config: ZoneConfig): ZoneState => ({
  phase: "away",
  side: config.side,
  tests: 0,
  flipped: false,
  retesting: false,
  age: 0,
  inside: 0,
  beyond: 0,
  depth: 0,
});

/** Penetration past the near edge: negative outside on the approach side. */
export const penetration = (
  price: number,
  c: ZoneConfig,
  side: 1 | -1,
): number => (side === 1 ? c.upper - price : price - c.lower);

export function stepZone(
  state: ZoneState,
  price: number,
  c: ZoneConfig,
): { state: ZoneState; events: ZoneEvent[] } {
  const events: ZoneEvent[] = [];
  const s = { ...state };
  const u = penetration(price, c, s.side);
  const width = c.upper - c.lower;
  const outside = () => {
    s.phase = u >= -c.approach ? "approach" : "away";
    s.age = s.inside = s.beyond = s.depth = 0;
    s.retesting = false;
  };

  if (s.phase === "expired") {
    if (u < -c.approach) outside();
    return { state: s, events };
  }
  if (s.phase === "away" || s.phase === "approach") {
    if (u >= -c.touch) {
      s.phase = "touch";
      s.age = 0;
      events.push("touch");
      if (s.flipped) {
        events.push("retest");
        s.flipped = false;
        s.retesting = true;
      }
      // One observation may jump from outside straight into the zone.
    } else if (s.phase === "away" && u >= -c.approach) {
      s.phase = "approach";
      events.push("approach");
      return { state: s, events };
    } else if (s.phase === "approach" && u < -(c.approach + c.hysteresis)) {
      s.phase = "away";
      events.push("leave");
      return { state: s, events };
    } else return { state: s, events };
  } else s.age++;

  s.depth = Math.max(s.depth, u);

  if (u > width + c.margin) {
    if (s.phase !== "beyond") {
      s.phase = "beyond";
      s.beyond = 0;
      events.push("breakout candidate");
    }
    s.inside = 0;
    if (++s.beyond >= c.dwell) {
      events.push("breakout confirmed");
      s.tests++;
      s.side = s.side === 1 ? -1 : 1;
      s.flipped = true;
      s.retesting = false;
      s.age = s.inside = s.beyond = s.depth = 0;
      // Under the new role the price is outside, on the approach side.
      s.phase =
        penetration(price, c, s.side) >= -c.approach ? "approach" : "away";
    }
    return { state: s, events };
  }

  if (s.phase === "beyond") {
    events.push("false breakout");
    s.phase = "inside";
    s.beyond = 0;
  }
  if (u >= 0) {
    if (s.phase === "touch") {
      s.phase = "inside";
      events.push("entry");
      if (u > 0) events.push("penetration");
    } else if (u > 0 && u > state.depth && state.depth <= 0)
      events.push("penetration");
    if (++s.inside === c.dwell) events.push("acceptance");
  } else {
    s.inside = 0;
    if (u <= -c.reject) {
      events.push("rejection");
      if (s.retesting) events.push("role reversal confirmed");
      s.tests++;
      outside();
      return { state: s, events };
    }
  }
  if (s.age >= c.timeout) {
    events.push("timeout");
    s.tests++;
    s.phase = "expired";
    s.retesting = false;
  }
  return { state: s, events };
}

export function runZone(
  prices: number[],
  config: ZoneConfig,
): { state: ZoneState; events: ZoneEvent[] }[] {
  let state = startZone(config);
  return prices.map((price) => {
    const out = stepZone(state, price, config);
    state = out.state;
    return out;
  });
}

export const phaseCode: Record<Phase, number> = {
  away: 0,
  approach: 1,
  touch: 2,
  inside: 3,
  beyond: 4,
  expired: 5,
};
