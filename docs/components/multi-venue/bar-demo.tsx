"use client";
import { useMemo, useState } from "react";
import { rule, runRule, type Params } from "@/lib/multi-venue";
import {
  baseScenario,
  generate,
  labParams,
  members,
} from "@/lib/multi-venue-lab";
import { Lines } from "./chart";
import { describeEvent } from "./rule";

export function VenueBarDemo({ id }: { id: string }) {
  const r = rule(id);
  const [data, setData] = useState<"example" | "synthetic">("example");
  const [changed, setChanged] = useState<Params>({});
  const [at, setAt] = useState<number>();

  const synthetic = useMemo(() => generate(baseScenario), []);
  const events = data === "example" ? r.example.events : synthetic;
  const venues = data === "example" ? r.example.venues : members(baseScenario);
  const params: Params = {
    ...Object.fromEntries(r.params.map((p) => [p.key, p.default])),
    ...(data === "example" ? r.example.params : labParams[id]),
    ...changed,
  };
  const last = events.length - 1;
  const cursor = Math.min(at ?? last, last);
  const valid = r.params.every((p) => {
    const v = params[p.key];
    return Number.isFinite(v) && v >= p.min && v <= p.max;
  });
  // Only events up to the cursor are replayed.
  const result = valid
    ? runRule(r, events.slice(0, cursor + 1), { venues, params })
    : null;

  return (
    <figure className="lab not-prose" aria-label={`${r.name} demonstration`}>
      <figcaption>
        <strong>Demonstration: {r.name}</strong>
        <span className="illustrative">Illustrative synthetic data</span>
      </figcaption>
      <div className="lab-controls">
        <label>
          Data
          <select
            value={data}
            onChange={(e) => {
              setData(e.target.value as typeof data);
              setChanged({});
              setAt(undefined);
            }}
          >
            <option value="example">Worked example</option>
            <option value="synthetic">Ten-second scenario</option>
          </select>
        </label>
        {r.params.map((p) => (
          <label key={p.key} title={p.meaning}>
            {p.label}
            <input
              type="number"
              min={p.min}
              max={p.max}
              step={p.step}
              value={Number.isNaN(params[p.key]) ? "" : params[p.key]}
              onChange={(e) =>
                setChanged({ ...changed, [p.key]: e.target.valueAsNumber })
              }
              style={{ width: "7rem" }}
            />
          </label>
        ))}
        <label className="lab-scrub">
          Replay to event {cursor} of {last}
          <input
            type="range"
            min={0}
            max={last}
            value={cursor}
            onChange={(e) => setAt(Number(e.target.value))}
          />
        </label>
      </div>
      {!result ? (
        <p role="alert">A parameter is outside its domain.</p>
      ) : (
        <>
          <Lines
            title={r.statistic}
            span={[events[0].t, events[last].t]}
            marks={result.bars.map((b) => b.availableTime)}
            series={[
              {
                name: r.statistic,
                points: result.steps.map((s, i) => [events[i].t, s.value]),
              },
            ]}
          />
          <p aria-live="polite">
            Event {cursor}: {describeEvent(events[cursor])}.{" "}
            <strong data-testid="bar-count">
              {result.bars.length} completed bar
              {result.bars.length === 1 ? "" : "s"}
            </strong>
            .
          </p>
          <div className="table-scroll" tabIndex={0}>
            <table>
              <thead>
                <tr>
                  <th>Bar</th>
                  <th>Events</th>
                  <th>Available (ms)</th>
                  <th>Reason</th>
                  <th>Statistic</th>
                  <th>{venues[0]} close</th>
                  <th>{venues[0]} volume</th>
                </tr>
              </thead>
              <tbody>
                {result.bars.slice(-6).map((b) => (
                  <tr key={b.id}>
                    <td>{b.id}</td>
                    <td>
                      {b.firstSeq}–{b.lastSeq}
                    </td>
                    <td>{b.availableTime}</td>
                    <td>{b.reason}</td>
                    <td>
                      {b.statistic === null
                        ? "—"
                        : Number(b.statistic.toFixed(4))}
                    </td>
                    <td>{b.close ?? "null"}</td>
                    <td>{b.volume}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </figure>
  );
}
