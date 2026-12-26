import { expect, test } from "@playwright/test";
import { readFileSync } from "node:fs";
import { resolve } from "../lib/configuration";
import {
  asOf,
  disagreement,
  eligible,
  externalClockExample,
  flowExample,
  instants,
  lookAhead,
  median,
  mid,
  type Quote,
  order,
  timeline,
  venueIds,
  watermark,
  weightedMedian,
} from "../lib/features/multistream";
import { alignTimeline } from "../lib/features/multistream-timeline";

const settings = {
  domain: "exchange",
  now: 310,
  extraDelay: 0,
  ties: "rank",
  first: "binance",
} as const;

test("receipt-time as-of never uses a message before it arrived", () => {
  for (let now = 0; now <= 1150; now += 5) {
    expect(lookAhead(timeline, now, "receipt")).toEqual([]);
    for (const held of Object.values(asOf(timeline, now)))
      expect(held.quote.receiptTime).toBeLessThanOrEqual(now);
  }
  expect(lookAhead(timeline, 310, "exchange").length).toBeGreaterThan(0);
});

test("later events never change an earlier as-of result", () => {
  const cut = timeline.filter((e) => e.receiptTime <= 500);
  expect(asOf(cut, 500)).toEqual(asOf(timeline, 500));
});

test("the clock domain decides who appears to lead", () => {
  expect(alignTimeline({ ...settings, now: 600 }).leader).toBe("binance");
  expect(alignTimeline({ ...settings, now: 600, first: "bybit" }).leader).toBe(
    "bybit",
  );
  expect(
    alignTimeline({ ...settings, now: 600, domain: "receipt" }).leader,
  ).toBe("bybit");
});

test("processing a tie one event at a time invents a divergence", () => {
  const rank = alignTimeline(settings).divergence;
  expect(rank).toBeCloseTo(19.96, 2);
  expect(alignTimeline({ ...settings, ties: "batch" }).divergence).toBe(0);
  const groups = instants(order(timeline, "exchange"), "exchange");
  expect(groups.some((g) => g.length === 2)).toBe(true);
});

test("a watermark releases in exchange order and reports late data", () => {
  const strict = watermark(timeline, 0);
  expect(strict.late.length).toBeGreaterThan(0);
  const patient = watermark(timeline, 1000);
  expect(patient.late).toEqual([]);
  expect(patient.released.length + patient.pending.length).toBe(
    timeline.length,
  );
  const times = watermark(timeline, 250).released.map((r) => r.event.eventTime);
  expect(times).toEqual([...times].sort((a, b) => a - b));
});

test("operators match the worked examples", () => {
  const flows = venueIds.map((v) => flowExample[v]);
  expect(disagreement(flows)).toBeCloseTo(0.8, 12);
  expect(disagreement([1, 1, 1])).toBe(0);
  expect(disagreement([5, -5])).toBe(1);
  expect(disagreement([0, 0])).toBeUndefined();
  expect(median([3, 1, 2, 4])).toBe(2.5);
  expect(weightedMedian([100, 101, 110], [5, 4, 1])).toBe(100.5);
  expect(median([])).toBeUndefined();
});

test("eligibility renormalizes, or invalidates by policy", () => {
  const inputs = [
    { venue: "binance", value: 1, age: 10 },
    { venue: "bybit", value: 2, age: 5000 },
    { venue: "okx" },
  ] as const;
  const policy = {
    weights: { binance: 0.5, bybit: 0.3, okx: 0.2 },
    maxAge: 1000,
  };
  const r = eligible(inputs, policy);
  expect(r.coverage).toBeCloseTo(0.5);
  expect(r.used).toEqual([{ venue: "binance", value: 1, weight: 1 }]);
  expect(r.excluded.map((e) => e.reason)).toEqual(["stale", "missing"]);
  expect(eligible(inputs, { ...policy, minCoverage: 0.6 }).valid).toBe(false);
  expect(eligible(inputs, { ...policy, required: ["okx"] }).used).toEqual([]);
  expect(eligible([{ venue: "okx" }]).valid).toBe(false);
});

test("the external clock fixture is in availability order", () => {
  expect(order(externalClockExample, "receipt")).toEqual(externalClockExample);
  expect(mid(timeline[0] as Quote)).toBe(100);
});

const config = readFileSync(
  "data/configuration/multi-stream/spectra.toml",
  "utf8",
);
const check = (...overrides: string[]) =>
  resolve({ read: () => config, overrides }).errors.join("\n");

test("the proposed multi-stream configuration is valid", () => {
  expect(check()).toBe("");
});

test("the documentation shows the checked configuration", () => {
  const page = readFileSync("content/multi-stream/configuration.mdx", "utf8");
  const blocks = [...page.matchAll(/^```toml\n([\s\S]*?)^```$/gm)];
  expect(blocks.length).toBeGreaterThan(5);
  for (const [, block] of blocks) expect(config).toContain(block);
});

test("invalid multi-stream configurations are rejected", () => {
  const cases: [string, string][] = [
    ['input.trades="x.parquet"', "not used when stream tables exist"],
    ['group.empty.max_age="1s"', "needs streams or groups"],
    ['group.external.exclude=["ghost"]', "no stream table named ghost"],
    ['features.flow_all.group="ghost"', "no group table named ghost"],
    ['features.flow_all.weighting="static"', "does not apply"],
    ['features.x.kind="volume_delta"', "features.x.sampling: required"],
    ['sampling.bad.kind="flow_disagreement"', "needs sources"],
    ['merge.order="modeled_receipt"', "modeled_delay: required"],
  ];
  for (const [override, message] of cases)
    expect(check(override), override).toContain(message);
});
