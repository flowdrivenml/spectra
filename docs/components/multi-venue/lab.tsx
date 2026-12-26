"use client";
import { useMemo, useState } from "react";
import {
  asOf,
  lookAhead,
  mid as quoteMid,
  timeline,
  venueIds,
  venueNames,
  type StreamEvent,
  type TimeDomain,
} from "@/lib/features/multistream";
import {
  divergenceBps,
  overlap,
  rule,
  rules,
  type MvEvent,
} from "@/lib/multi-venue";
import {
  baseScenario,
  DT,
  flowViews,
  generate,
  labParams,
  labVenues,
  mainParam,
  members,
  referencePrice,
  sample,
  stateAt,
  STEPS,
  volumeProfiles,
  weightsFor,
  type Reference,
  type Scenario,
  type VenueState,
  type Weighting,
} from "@/lib/multi-venue-lab";
import { Lines } from "./chart";
import { ExternalClockDemo } from "./external-clock";

export const demos = {
  flow: "Local and consolidated order flow",
  agreement: "Flow agreement and disagreement",
  liquidity: "Multi-venue liquidity aggregation",
  alignment: "Causal alignment and delayed observations",
  external: "External sampling clocks",
  divergence: "Divergence and convergence",
  absorption: "Distributed absorption",
  spatial: "Spatial support and resistance agreement",
  sampling: "Compare sampling methods",
} as const;
export type Demo = keyof typeof demos;

const n = (v: number | null | undefined, digits = 2) =>
  v === null || v === undefined
    ? "—"
    : v.toLocaleString("en-US", { maximumFractionDigits: digits });

type View = {
  events: MvEvent[];
  venues: string[];
  states: VenueState[];
  now: number;
  target: string;
  weighting: Weighting;
  reference: Reference;
};

function Table({
  head,
  rows,
}: {
  head: string[];
  rows: (string | number)[][];
}) {
  return (
    <div className="table-scroll" tabIndex={0}>
      <table>
        <thead>
          <tr>
            {head.map((h) => (
              <th key={h}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={i}>
              {row.map((cell, j) => (
                <td key={j}>{cell}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Sample a quantity of the venue states every DT up to the cursor. */
function series(
  view: View,
  f: (states: VenueState[]) => number | null | undefined,
) {
  const points: [number, number | null][] = [];
  for (let t = 0; t <= view.now; t += DT)
    points.push([t, f(stateAt(view.events, view.venues, t + DT - 1)) ?? null]);
  return points;
}
const span: [number, number] = [0, STEPS * DT];

function Flow({ view }: { view: View }) {
  const f = flowViews(view.states, view.target, view.weighting);
  return (
    <>
      <Table
        head={["Venue", "Buy notional", "Sell notional", "Local imbalance"]}
        rows={view.states.map((s) => [
          s.venue + (s.status === "ok" ? "" : ` (${s.status})`),
          n(s.buy, 0),
          n(s.sell, 0),
          n(f.local.get(s.venue), 3),
        ])}
      />
      <Table
        head={["Architecture", "Value"]}
        rows={[
          [`Local: ${view.target} only`, n(f.local.get(view.target), 3)],
          ["Aggregate trades, then take the ratio", n(f.pooled, 3)],
          [
            `Take ratios, then average (${view.weighting} weights)`,
            n(f.averaged, 3),
          ],
          [`External: every venue except ${view.target}`, n(f.external, 3)],
        ]}
      />
      <Lines
        title="Order flow imbalance of executed trades (2 s window)"
        span={span}
        series={[
          {
            name: "local target",
            points: series(view, (s) =>
              flowViews(s, view.target).local.get(view.target),
            ),
          },
          {
            name: "pooled",
            points: series(view, (s) => flowViews(s, view.target).pooled),
          },
          {
            name: "external",
            points: series(view, (s) => flowViews(s, view.target).external),
          },
        ]}
      />
    </>
  );
}

function Agreement({ view }: { view: View }) {
  const used = view.states.filter((s) => s.status === "ok");
  const net = used.reduce((a, s) => a + s.buy - s.sell, 0);
  const gross = used.reduce((a, s) => a + Math.abs(s.buy - s.sell), 0);
  const d = flowViews(view.states, view.target).disagreement;
  return (
    <>
      <Table
        head={["Venue", "Signed notional", "Direction"]}
        rows={used.map((s) => [
          s.venue,
          n(s.buy - s.sell, 0),
          s.buy > s.sell ? "buying" : s.buy < s.sell ? "selling" : "none",
        ])}
      />
      <p aria-live="polite">
        Combined {n(net, 0)}, gross {n(gross, 0)}, disagreement{" "}
        <strong data-testid="lab-d">{n(d, 3)}</strong> = 1 − |combined| / gross.
      </p>
      <Lines
        title="Disagreement D (2 s window)"
        span={span}
        series={[
          {
            name: "D",
            points: series(view, (s) => flowViews(s, view.target).disagreement),
          },
        ]}
      />
    </>
  );
}

function Liquidity({ view }: { view: View }) {
  const used = view.states.filter((s) => s.status === "ok");
  const bid = used.reduce((a, s) => a + s.bidQty!, 0);
  const ask = used.reduce((a, s) => a + s.askQty!, 0);
  const share = (s: VenueState) => (s.bidQty! + s.askQty!) / (bid + ask);
  const w = weightsFor(view.states, view.weighting);
  const mean = used.reduce(
    (a, s) =>
      a + w.get(s.venue)! * ((s.bidQty! - s.askQty!) / (s.bidQty! + s.askQty!)),
    0,
  );
  return (
    <>
      <Table
        head={[
          "Venue",
          "Status",
          "Bid depth",
          "Ask depth",
          "Share",
          "Weight",
          "Mid",
        ]}
        rows={view.states.map((s) => [
          s.venue,
          s.status,
          n(s.bidQty, 0),
          n(s.askQty, 0),
          s.status === "ok" ? n(share(s), 3) : "excluded",
          n(w.get(s.venue), 3),
          n(s.mid),
        ])}
      />
      <Table
        head={["Measure", "Value"]}
        rows={[
          ["Consolidated bid depth (sum of eligible)", n(bid, 0)],
          ["Consolidated ask depth", n(ask, 0)],
          [
            "Imbalance of the sums",
            used.length ? n((bid - ask) / (bid + ask), 3) : "—",
          ],
          ["Weighted mean of venue imbalances", used.length ? n(mean, 3) : "—"],
          [
            "Concentration (Herfindahl of depth shares)",
            used.length
              ? n(
                  used.reduce((a, s) => a + share(s) ** 2, 0),
                  3,
                )
              : "—",
          ],
          [
            `Reference price (${view.reference})`,
            n(
              referencePrice(
                view.states,
                view.reference,
                view.target,
                view.weighting,
              ),
              4,
            ),
          ],
        ]}
      />
    </>
  );
}

function Alignment() {
  const [now, setNow] = useState(300);
  const [delay, setDelay] = useState(0);
  // Extra delay moves only the moment Binance messages are received.
  const events: StreamEvent[] = timeline.map((e) =>
    e.venue === "binance" ? { ...e, receiptTime: e.receiptTime + delay } : e,
  );
  const domains: [TimeDomain, string][] = [
    ["receipt", "Receipt-time as-of (causal)"],
    ["exchange", "Exchange-time join (retrospective)"],
  ];
  return (
    <>
      <div className="lab-controls">
        <label className="lab-scrub">
          Evaluate at t = {now} ms
          <input
            type="range"
            min={0}
            max={1000}
            step={5}
            value={now}
            onChange={(e) => setNow(Number(e.target.value))}
          />
        </label>
        <label>
          Extra Binance delay: {delay} ms
          <input
            type="range"
            min={0}
            max={300}
            step={10}
            value={delay}
            onChange={(e) => setDelay(Number(e.target.value))}
          />
        </label>
      </div>
      {domains.map(([domain, title]) => {
        const held = asOf(events, now, domain);
        const early = lookAhead(events, now, domain);
        return (
          <div key={domain}>
            <h4>{title}</h4>
            <Table
              head={["Venue", "Mid used", "Age (ms)"]}
              rows={venueIds.map((v) => [
                venueNames[v],
                n(held[v] ? quoteMid(held[v]!.quote) : null),
                n(held[v]?.age, 0),
              ])}
            />
            <p data-testid={`lookahead-${domain}`}>
              Messages used before they had arrived: {early.length}
              {early.length > 0 &&
                ` (${early.map((e) => `${venueNames[e.venue]} #${e.seq}`).join(", ")})`}
              .
            </p>
          </div>
        );
      })}
    </>
  );
}

function Divergence({ view }: { view: View }) {
  const seen = view.events.filter((e) => e.t <= view.now);
  const apart = sample("multi-venue-divergence", seen, view.venues);
  const together = sample("price-convergence", seen, view.venues);
  const bps = (states: VenueState[]) =>
    divergenceBps(
      Object.fromEntries(
        states.filter((s) => s.status === "ok").map((s) => [s.venue, s.mid!]),
      ),
      view.reference === "weighted" ? "median" : view.reference,
      view.target,
    );
  return (
    <>
      <Lines
        title={`Largest divergence, bps (${view.reference === "weighted" ? "median" : view.reference} reference)`}
        span={span}
        series={[{ name: "divergence", points: series(view, bps) }]}
        levels={[{ value: 15, label: "H" }]}
      />
      <p>
        Divergence bars (median reference):{" "}
        {apart.bars.map((b) => `${b.availableTime} ms`).join(", ") || "none"}.
        Convergence bars:{" "}
        {together.bars.map((b) => `${b.availableTime} ms`).join(", ") || "none"}
        .
      </p>
    </>
  );
}

function Absorption({ view }: { view: View }) {
  const seen = view.events.filter((e) => e.t <= view.now);
  const result = sample("distributed-absorption", seen, view.venues);
  return (
    <>
      <Lines
        title="One-sided aggressive notional with limited displacement"
        span={span}
        series={[
          {
            name: "accumulated",
            points: result.steps.map((s, i) => [seen[i].t, s.value]),
          },
        ]}
        marks={result.bars.map((b) => b.availableTime)}
      />
      <Table
        head={["Bar", "Available (ms)", "Inferred", "Notional"]}
        rows={result.bars.map((b) => [
          b.id,
          b.availableTime,
          b.reason,
          n(b.statistic, 0),
        ])}
      />
      <p>
        Absorption is inferred from trades and prices. It does not identify who
        absorbed, or why.
      </p>
    </>
  );
}

function Spatial({ view }: { view: View }) {
  const profiles = volumeProfiles(view.events, view.venues, view.now);
  const bins = [...new Set(profiles.flatMap((p) => [...p.keys()]))].sort(
    (a, b) => b - a,
  );
  const active = profiles.filter((p) => p.size);
  const used = view.states.filter((s) => s.status === "ok");
  return (
    <>
      <h4>Executed notional by price bin (3 s window)</h4>
      <Table
        head={["Price from", ...view.venues, "Consolidated"]}
        rows={bins.map((bin) => [
          n(bin * 0.05),
          ...profiles.map((p) => n(p.get(bin) ?? 0, 0)),
          n(
            profiles.reduce((a, p) => a + (p.get(bin) ?? 0), 0),
            0,
          ),
        ])}
      />
      <p aria-live="polite">
        Mean pairwise overlap of executed profiles:{" "}
        <strong>{n(overlap(active), 3)}</strong>. Resting depth is a different
        observation: bids{" "}
        {n(
          used.reduce((a, s) => a + s.bidQty!, 0),
          0,
        )}
        , asks{" "}
        {n(
          used.reduce((a, s) => a + s.askQty!, 0),
          0,
        )}{" "}
        next to the current mids, whether or not anything has traded there.
      </p>
    </>
  );
}

function Sampling({ view }: { view: View }) {
  const [id, setId] = useState("market-participation");
  const [other, setOther] = useState("flow-disagreement");
  const [value, setValue] = useState<number>();
  const key = mainParam[id];
  const spec = rule(id).params.find((p) => p.key === key)!;
  const threshold = value ?? labParams[id][key] ?? spec.default;
  const seen = view.events.filter((e) => e.t <= view.now);
  const valid = threshold >= spec.min && threshold <= spec.max;
  const runs = [
    valid ? sample(id, seen, view.venues, { [key]: threshold }) : null,
    sample(other, seen, view.venues),
  ];
  const options = rules.map((r) => (
    <option key={r.id} value={r.id}>
      {r.name}
    </option>
  ));
  return (
    <>
      <div className="lab-controls">
        <label>
          Sampling method
          <select
            value={id}
            onChange={(e) => {
              setId(e.target.value);
              setValue(undefined);
            }}
          >
            {options}
          </select>
        </label>
        <label>
          {spec.label}
          <input
            type="number"
            min={spec.min}
            max={spec.max}
            step={spec.step}
            value={Number.isNaN(threshold) ? "" : threshold}
            onChange={(e) => setValue(e.target.valueAsNumber)}
          />
        </label>
        <label>
          Compare with
          <select value={other} onChange={(e) => setOther(e.target.value)}>
            {options}
          </select>
        </label>
      </div>
      {[id, other].map((name, i) => (
        <Lines
          key={i}
          title={`${rule(name).name}: ${runs[i]?.bars.length ?? 0} bars`}
          span={span}
          marks={runs[i]?.bars.map((b) => b.availableTime)}
          series={[
            {
              name: rule(name).statistic,
              points: runs[i]?.steps.map((s, j) => [seen[j].t, s.value]) ?? [],
            },
          ]}
          height={120}
        />
      ))}
      <p>
        Different methods emit at different rates. Match average emission rates
        before comparing anything computed on their rows.
      </p>
    </>
  );
}

const views = {
  flow: Flow,
  agreement: Agreement,
  liquidity: Liquidity,
  divergence: Divergence,
  absorption: Absorption,
  spatial: Spatial,
  sampling: Sampling,
};

export function MultiVenueLab({ demo }: { demo?: Demo }) {
  const [chosen, setChosen] = useState<Demo>(demo ?? "flow");
  const [s, setScenario] = useState<Scenario>(baseScenario);
  const [step, setStep] = useState(STEPS);
  const [weighting, setWeighting] = useState<Weighting>("equal");
  const [reference, setReference] = useState<Reference>("median");
  const [wanted, setTarget] = useState(labVenues[1]);

  const venues = members(s);
  const target = venues.includes(wanted) ? wanted : venues[0];
  const events = useMemo(() => generate(s), [s]);
  const now = step * DT;
  const view: View = {
    events,
    venues,
    states: stateAt(events, venues, now),
    now,
    target,
    weighting,
    reference,
  };
  const set = (change: Partial<Scenario>) => setScenario({ ...s, ...change });
  const slider = (
    label: string,
    key: "delayMs" | "divergenceBps" | "imbalance" | "concentration",
    min: number,
    max: number,
    by: number,
  ) => (
    <label>
      {label}: {s[key]}
      <input
        type="range"
        aria-label={label}
        min={min}
        max={max}
        step={by}
        value={s[key]}
        onChange={(e) => set({ [key]: Number(e.target.value) })}
      />
    </label>
  );
  const pick = (
    label: string,
    value: string,
    options: [string, string][],
    onChange: (v: string) => void,
  ) => (
    <label>
      {label}
      <select value={value} onChange={(e) => onChange(e.target.value)}>
        {options.map(([k, name]) => (
          <option key={k} value={k}>
            {name}
          </option>
        ))}
      </select>
    </label>
  );
  const none: [string, string][] = [
    ["", "None"],
    ...venues.map((v): [string, string] => [v, v]),
  ];
  const fixed = chosen === "external" || chosen === "alignment";
  const Body = fixed ? null : views[chosen];

  return (
    <figure className="lab not-prose" aria-label="Multi-venue laboratory">
      <figcaption>
        <strong>{demos[chosen]}</strong>
        <span className="illustrative">Illustrative synthetic data</span>
      </figcaption>
      {!demo && (
        <div className="lab-controls">
          {pick(
            "Demonstration",
            chosen,
            Object.entries(demos) as [string, string][],
            (v) => setChosen(v as Demo),
          )}
        </div>
      )}
      {!fixed && (
        <details className="lab-settings" open>
          <summary>Scenario and computation</summary>
          <div className="lab-params">
            <label>
              Venues: {s.venues}
              <input
                type="range"
                aria-label="Number of venues"
                min={2}
                max={5}
                value={s.venues}
                onChange={(e) => set({ venues: Number(e.target.value) })}
              />
            </label>
            <fieldset>
              <legend>Participating</legend>
              {labVenues.slice(0, s.venues).map((v) => (
                <label key={v}>
                  <span>
                    <input
                      type="checkbox"
                      checked={!s.disabled.includes(v)}
                      // At least two venues stay in the group.
                      disabled={!s.disabled.includes(v) && venues.length <= 2}
                      onChange={() =>
                        set({
                          disabled: s.disabled.includes(v)
                            ? s.disabled.filter((x) => x !== v)
                            : [...s.disabled, v],
                        })
                      }
                    />{" "}
                    {v}
                  </span>
                </label>
              ))}
            </fieldset>
            {slider(`${labVenues[0]} feed delay (ms)`, "delayMs", 0, 1000, 50)}
            {slider(
              `${labVenues[1]} divergence (bps)`,
              "divergenceBps",
              0,
              60,
              5,
            )}
            {slider("Order flow imbalance bias", "imbalance", -1, 1, 0.1)}
            {slider(
              `${labVenues[0]} share of liquidity`,
              "concentration",
              0.1,
              0.9,
              0.1,
            )}
            {pick("Missing observations", s.missing, none, (v) =>
              set({ missing: v }),
            )}
            {pick("Stale venue", s.stale, none, (v) => set({ stale: v }))}
            {pick(
              "Target venue",
              target,
              venues.map((v): [string, string] => [v, v]),
              setTarget,
            )}
            {pick(
              "Venue weighting",
              weighting,
              [
                ["equal", "Equal"],
                ["notional", "Traded notional"],
                ["liquidity", "Displayed liquidity"],
                ["freshness", "Freshness"],
              ],
              (v) => setWeighting(v as Weighting),
            )}
            {pick(
              "Reference price",
              reference,
              [
                ["median", "Median mid"],
                ["weighted", "Weighted mean mid"],
                ["leave-one-out", "Median without the venue"],
                ["anchor", "Target venue mid"],
              ],
              (v) => setReference(v as Reference),
            )}
            <label className="lab-scrub">
              Replay time: {now} ms
              <input
                type="range"
                aria-label="Replay time"
                min={1}
                max={STEPS}
                value={step}
                onChange={(e) => setStep(Number(e.target.value))}
              />
            </label>
            <button
              type="button"
              onClick={() => {
                setScenario(baseScenario);
                setStep(STEPS);
              }}
            >
              Reset scenario
            </button>
          </div>
        </details>
      )}
      {chosen === "external" && <ExternalClockDemo />}
      {chosen === "alignment" && <Alignment />}
      {Body && <Body view={view} />}
    </figure>
  );
}
