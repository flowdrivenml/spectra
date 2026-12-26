// Contract for the documentation's sampling operators. This is website
// demonstration code: it is not the proposed Rust engine.

export type Venue = "A" | "B";
/** Price in integer ticks, size in integer units. Best level first. */
export type Level = [price: number, size: number];

export type MarketEvent =
  | {
      kind: "trade";
      /** Milliseconds from the start. Array order is processing order. */
      t: number;
      venue?: Venue;
      price: number;
      qty: number;
      /** Aggressor: 1 buy, -1 sell, 0 unknown. */
      side: 1 | -1 | 0;
    }
  | {
      kind: "book";
      t: number;
      venue?: Venue;
      bids: Level[];
      asks: Level[];
    }
  /** The feed was interrupted: state before this point is not a predecessor. */
  | { kind: "gap"; t: number; venue?: Venue }
  /** A clock tick with no market information. */
  | { kind: "timer"; t: number };

export type Book = { t: number; bids: Level[]; asks: Level[] };

/** Market state maintained once by the runner and shared by all operators. */
export type Market = {
  /** Latest valid book per venue, already including the current event. */
  books: Partial<Record<Venue, Book>>;
  /** Index of the current event. */
  seq: number;
};

export type Params = Record<string, number>;

export type ParamSpec = {
  key: string;
  /** TeX-free symbol such as "N", "θ" or "h_T". */
  symbol: string;
  label: string;
  type: "integer" | "number";
  min: number;
  max: number;
  step: number;
  /** Illustrative value for the scenario streams, not a recommendation. */
  default: number;
  unit: string;
  meaning: string;
  /** What a larger value does. */
  raising: string;
  optional?: boolean;
};

export type Decision = {
  /** Closing statistic after this event; null while undefined (warm-up). */
  value: number | null;
  /** Threshold in force for that decision. */
  threshold: number | null;
  /** Close the open bar, including this event, for this reason. */
  close?: string;
  /** false: this event belongs to no bar (episode-only sampling). */
  include?: false;
  /** Two-sided statistics, for plotting. */
  positive?: number;
  negative?: number;
  /** Intermediate quantities shown in the event inspector. */
  detail?: Record<string, number | string>;
};

export type Operator<S = any> = {
  id: string;
  name: string;
  category:
    | "Standard"
    | "Imbalance"
    | "Run"
    | "Price movement"
    | "Absorption"
    | "Generalized"
    | "Experimental"
    | "User defined";
  summary: string;
  inputs: ("trades" | "book" | "timer" | "two venues")[];
  provenance:
    | "Established methodology"
    | "Literature-based adaptation"
    | "Existing FinThesis prototype"
    | "Spectra research proposal"
    | "Experimental Spectra construction"
    | "User-defined methodology";
  /** Site path of the specification, e.g. "/features/sampling/tick-bars/". */
  docs: string;
  /** Name of the closing statistic, shown on the chart axis. */
  statistic: string;
  params: ParamSpec[];
  /** All persistent state. Must be plain JSON so it can be checkpointed. */
  init(params: Params): S;
  /**
   * Called before the event is added to the open bar. Returning a reason
   * closes the open bar WITHOUT this event (for example, a time boundary
   * observed through a later event). `reset` runs before `step`.
   */
  before?(
    state: S,
    event: MarketEvent,
    params: Params,
    market: Market,
  ): string | null;
  /** Update state with one event and decide whether the bar closes. */
  step(state: S, event: MarketEvent, params: Params, market: Market): Decision;
  /** Clear bar-local state only. Continuous state must survive. */
  reset(state: S, params: Params): void;
  /** A feed gap: drop whatever may not cross it. The open bar is discarded. */
  invalidate(state: S, params: Params): void;
  /** The hand-checked example used on the specification page. */
  example: {
    events: MarketEvent[];
    params: Params;
    /** Indices of the events that cause each bar to close. */
    closes: number[];
  };
};

export type Bar = {
  id: number;
  /** Feed segment; increments at every gap. */
  segment: number;
  firstSeq: number;
  lastSeq: number;
  /** Event that made the closure observable (may follow lastSeq). */
  triggerSeq: number;
  openTime: number;
  closeTime: number;
  availableTime: number;
  /** Null when the bar contains no trades. */
  open: number | null;
  high: number | null;
  low: number | null;
  close: number | null;
  trades: number;
  events: number;
  volume: number;
  buyVolume: number;
  sellVolume: number;
  /** Sum of price (ticks) times quantity: a linear contract, multiplier 1. */
  notional: number;
  statistic: number | null;
  threshold: number | null;
  overshoot: number | null;
  reason: string;
};

export type Step = Decision & { seq: number; closed?: Bar };
