// Demonstrations for the multi-venue feature pages. Inputs are invented.
import { disagreement, median } from "../multistream";
import { breadth, gate, hhi, imbalance, sum } from "../multi-venue-measures";
import type { Demo } from "../types";
import { none, param, parts, sequence, show } from "./geometry-common";

const id = (page: string) => "multi-venue/features/" + page;

/** Rows of `width` numbers, or null when the input does not fit. */
const rows = (input: number[], width: number) =>
  Number.isInteger(width) &&
  input.length > 0 &&
  input.length % width === 0 &&
  input.every(Number.isFinite)
    ? parts(input, input.length / width)
    : null;

const flows = sequence(
  id("order-flow/consolidated-signed-traded-notional"),
  "Local versus consolidated order flow",
  "Per venue: buy notional, sell notional (millions)",
  [],
  (input) => {
    const venues = rows(input, 2);
    if (!venues || input.some((v) => v < 0))
      return none("enter non-negative buy, sell pairs");
    const buy = sum(venues.map((v) => v[0]));
    const sell = sum(venues.map((v) => v[1]));
    if (!(buy + sell > 0)) return none("no activity");
    const local = venues.map(([b, s]) => (b + s > 0 ? imbalance(b, s) : null));
    const active = local.filter((v): v is number => v !== null);
    return {
      value: buy - sell,
      vars: {
        "local signed notional": show(venues.map(([b, s]) => b - s)),
        "local imbalances": local.map((v) => v?.toFixed(3) ?? "—").join(", "),
        "pooled imbalance": imbalance(buy, sell),
        "mean of local imbalances": sum(active) / active.length,
      },
    };
  },
  { input: [8, 3, 1, 5, 2, 1], value: 2 },
);

const venueFlows = "Signed notional per venue (millions)";
const minimum = param(
  "a",
  "a_min",
  "Minimum venue activity",
  0,
  [0, 10, 0.5],
  "million",
  "Venues with a smaller absolute flow are dropped",
  "ignores small venues",
);
const active = (input: number[], a: number) =>
  input.every(Number.isFinite)
    ? input.filter((f) => Math.abs(f) >= a && f !== 0)
    : [];
const flowVars = (f: number[]) => ({
  venues: f.length,
  "net flow": sum(f),
  "gross flow": sum(f.map(Math.abs)),
});

const disagree = sequence(
  id("order-flow/cross-venue-flow-disagreement"),
  "Cross-venue flow disagreement",
  venueFlows,
  [minimum],
  (input, p) => {
    const f = active(input, p.a);
    const value = disagreement(f);
    return value === undefined
      ? none("zero denominator: undefined")
      : { value, vars: flowVars(f) };
  },
  { input: [5, -4, 1], params: { a: 0 }, value: 0.8 },
);

const agree = sequence(
  id("order-flow/cross-venue-flow-agreement"),
  "Cross-venue flow agreement",
  venueFlows,
  [minimum],
  (input, p) => {
    const f = active(input, p.a);
    const d = disagreement(f);
    return d === undefined
      ? none("zero denominator: undefined")
      : {
          value: 1 - d,
          vars: {
            ...flowVars(f),
            buyers: f.filter((x) => x > 0).length,
            sellers: f.filter((x) => x < 0).length,
          },
        };
  },
  { input: [5, -4, 1], params: { a: 0 }, value: 0.2 },
);

const depth = sequence(
  id("liquidity/consolidated-displayed-depth"),
  "Multi-venue liquidity aggregation",
  "Per venue: bid depth, ask depth within the band (BTC)",
  [],
  (input) => {
    const venues = rows(input, 2);
    if (!venues || input.some((v) => v < 0))
      return none("enter non-negative bid, ask pairs");
    const bid = sum(venues.map((v) => v[0]));
    const ask = sum(venues.map((v) => v[1]));
    if (!(bid + ask > 0)) return none("no displayed depth");
    const own = venues.map(([b, a]) => b + a);
    return {
      value: bid + ask,
      vars: {
        "bid depth": bid,
        "ask depth": ask,
        "depth imbalance": imbalance(bid, ask),
        "venue depth": show(own),
        "effective venues": 1 / hhi(own),
      },
    };
  },
  { input: [5, 4, 3, 4, 2, 1], value: 19 },
);

const prices = sequence(
  id("price-discovery/maximum-price-divergence"),
  "Cross-venue divergence and convergence",
  "Venue mids, one group per time step",
  [
    param(
      "v",
      "V",
      "Venues per time step",
      3,
      [2, 6, 1],
      "none",
      "How many consecutive numbers form one time step",
      "regroups the input",
    ),
  ],
  (input, p) => {
    const steps = rows(input, p.v);
    if (!steps || input.some((v) => v <= 0))
      return none("enter positive mids, V per time step");
    const series = steps.map(
      (m) => ((Math.max(...m) - Math.min(...m)) / median(m)!) * 1e4,
    );
    return {
      value: series[series.length - 1],
      vars: {
        "time steps": steps.length,
        "largest divergence (bps)": Math.max(...series),
      },
      series,
    };
  },
  {
    input: [
      100, 100, 100, 99.9, 100, 100.3, 100.2, 100.3, 100.6, 100.4, 100.4, 100.5,
    ],
    params: { v: 3 },
    value: ((100.5 - 100.4) / 100.4) * 1e4,
  },
);

const absorption = sequence(
  id("support-resistance/consolidated-absorption-strength"),
  "Distributed absorption",
  "Per venue: aggressive sell quantity, adverse move (bps)",
  [
    param(
      "k",
      "κ",
      "Gate scale",
      2,
      [0.5, 10, 0.5],
      "bps",
      "Adverse move that reduces a trade to 37 percent",
      "discounts price movement less",
    ),
  ],
  (input, p) => {
    const venues = rows(input, 2);
    if (!venues || venues.some(([q]) => q < 0))
      return none("enter quantity, adverse move pairs");
    const absorbed = venues.map(([q, d]) => q * gate(d, p.k));
    const total = sum(absorbed);
    return {
      value: total,
      vars: {
        "absorbed per venue": show(absorbed),
        "executed total": sum(venues.map((v) => v[0])),
        "effective venues": total > 0 ? 1 / hhi(absorbed) : null,
      },
    };
  },
  {
    input: [10, 0, 6, 2],
    params: { k: 2 },
    value: 10 + 6 * Math.exp(-1),
  },
);

const threshold = param(
  "t",
  "θ",
  "Venue threshold",
  3,
  [0.5, 20, 0.5],
  "BTC",
  "Quantity a venue needs to count as confirming",
  "asks for more evidence per venue",
);

const confirmation = sequence(
  id("support-resistance/support-confirmation-breadth"),
  "Executed versus resting support confirmation",
  "Per venue: absorbed sell quantity, resting bid quantity",
  [threshold],
  (input, p) => {
    const venues = rows(input, 2);
    if (!venues || input.some((v) => v < 0))
      return none("enter non-negative absorbed, resting pairs");
    return {
      value: breadth(
        venues.map((v) => v[0]),
        p.t,
      ),
      vars: {
        venues: venues.length,
        "resting bid breadth": breadth(
          venues.map((v) => v[1]),
          p.t,
        ),
      },
    };
  },
  { input: [12, 1, 5, 2, 0, 20], params: { t: 3 }, value: 2 / 3 },
);

const zones = sequence(
  id("spatial/multi-venue-support-zones"),
  "Spatial support agreement",
  "Absorbed sell volume by bin for venue 1, then 2; then resting bids for venue 1, then 2",
  [
    param(
      "t",
      "θ",
      "Zone threshold",
      10,
      [1, 50, 1],
      "BTC",
      "Consolidated quantity a bin needs",
      "keeps only heavier bins",
    ),
  ],
  (input, p) => {
    const four = rows(input, input.length / 4);
    if (!four || input.some((v) => v < 0))
      return none("enter four equally long non-negative profiles");
    const zonesOf = (a: number[], b: number[]) =>
      a.flatMap((q, j) =>
        q > 0 && b[j] > 0 && q + b[j] >= p.t ? [j + 1] : [],
      );
    const [a, b, restA, restB] = four;
    const executed = zonesOf(a, b);
    const resting = zonesOf(restA, restB);
    return {
      value: executed.length,
      vars: {
        "absorbed per bin": show(a.map((q, j) => q + b[j])),
        "executed-volume zones (bins)": executed.join(", ") || "none",
        "resting-liquidity zones (bins)": resting.join(", ") || "none",
      },
    };
  },
  {
    input: [6, 1, 0, 5, 0, 0, 1, 2, 9, 0, 3, 8],
    params: { t: 10 },
    value: 1,
  },
);

export const demos: Demo[] = [
  flows,
  disagree,
  agree,
  depth,
  prices,
  absorption,
  confirmation,
  zones,
];
