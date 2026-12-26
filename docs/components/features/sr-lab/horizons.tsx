"use client";
import { useMemo, useState } from "react";
import {
  END,
  defaults,
  definitions,
  field,
  replay,
  scenarioEvents,
  scenarioIds,
  scripts,
  type Definition,
  type Frame,
  type ScenarioId,
} from "@/lib/features/sr-lab";
import { Choice, Lines, Slider, format } from "../lab/shared";

/** Buckets whose field on either side reaches half of that side's maximum. */
function significant(frame: Frame, definition: Definition) {
  const out = new Set<number>();
  for (const side of ["support", "resistance"] as const) {
    const values = frame.rows.map((r) =>
      frame.reference !== null &&
      (side === "support" ? r.mid < frame.reference : r.mid > frame.reference)
        ? (field(r, side, definition) ?? 0)
        : 0,
    );
    const max = Math.max(0, ...values);
    values.forEach((v, i) => {
      if (max > 0 && v >= 0.5 * max) out.add(frame.rows[i].price);
    });
  }
  return out;
}

const choices = [10, 30, 60, 120, 300, 900, null];
const name = (h: number | null) => (h === null ? "no decay" : `${h} s`);

export default function Horizons() {
  const [scenario, setScenario] = useState<ScenarioId>("F");
  const [definition, setDefinition] = useState<Definition>("volume");
  const [t, setT] = useState(END);
  const [own, setOwn] = useState(2);
  const events = useMemo(() => scenarioEvents(scenario), [scenario]);
  const horizons = [choices[own], 10, 120, null];
  const frames = useMemo(
    () =>
      [choices[own], 10, 120, null].map((halfLife) =>
        replay(events, t, {
          ...defaults,
          halfLife,
          support: definition,
          resistance: definition,
          weighting: "uniform",
        }),
      ),
    [events, t, own, definition],
  );
  const sets = frames.map((f) => significant(f, definition));
  const fixed = sets.slice(1);
  const union = new Set(fixed.flatMap((s) => [...s]));
  const common = [...union].filter((p) => fixed.every((s) => s.has(p)));
  return (
    <figure className="lab feat flab srl not-prose" aria-label="Horizon lab">
      <figcaption>
        <strong>One trade history, several memories</strong>
        <span className="illustrative">Illustrative scenarios</span>
      </figcaption>
      <div className="lab-controls">
        <Choice
          label="Scenario"
          value={scenario}
          options={scenarioIds.map((id) => [id, scripts[id].name])}
          onChange={setScenario}
        />
        <Choice
          label="Field"
          value={definition}
          options={Object.entries(definitions) as [Definition, string][]}
          onChange={setDefinition}
        />
        <Slider label="Second" value={t} min={1} max={END} onChange={setT} />
        <Slider
          label={`Your half-life (${name(choices[own])})`}
          value={own}
          min={0}
          max={choices.length - 1}
          onChange={setOwn}
        />
      </div>
      <div className="lab-panels">
        {frames.map((f, k) => {
          const data = f.rows.filter((r) => r.price >= 82 && r.price <= 119);
          const value = (r: (typeof data)[number]) =>
            (f.reference !== null && r.mid < f.reference
              ? field(r, "support", definition)
              : field(r, "resistance", definition)) ?? 0;
          const max = Math.max(0, ...data.map(value));
          return (
            <section key={k}>
              <h4>
                {k === 0 ? "Yours: " : ""}
                {name(horizons[k])}
              </h4>
              <svg
                viewBox="0 0 200 304"
                role="img"
                aria-label={`Field with half-life ${name(horizons[k])}; significant prices ${[...sets[k]].join(", ") || "none"}`}
              >
                {data.map((r) => (
                  <rect
                    key={r.price}
                    className={
                      sets[k].has(r.price)
                        ? f.reference !== null && r.mid < f.reference
                          ? "srl-bid"
                          : "srl-ask"
                        : "srl-neutral"
                    }
                    x={28}
                    y={(119 - r.price) * 8}
                    width={max > 0 ? (value(r) / max) * 170 : 0}
                    height={7}
                  />
                ))}
                {[85, 95, 105, 115].map((p) => (
                  <text key={p} x={2} y={(119 - p) * 8 + 7}>
                    {p}
                  </text>
                ))}
                {f.reference !== null && (
                  <line
                    className="srl-ref"
                    x1={24}
                    x2={200}
                    y1={(119 - f.reference) * 8 + 4}
                    y2={(119 - f.reference) * 8 + 4}
                  />
                )}
              </svg>
              <p>
                Significant:{" "}
                {[...sets[k]].sort((a, b) => a - b).join(", ") || "none"}
              </p>
            </section>
          );
        })}
      </div>
      <p className="feat-value">
        Agreement of the three fixed memories:{" "}
        <output>{union.size ? format(common.length / union.size) : "—"}</output>{" "}
        <span>
          {common.length} of {union.size} significant prices are significant in
          all three.
        </span>
      </p>
      <Lines
        label="Support output over time under your half-life and under no decay"
        series={[
          {
            name: `Support, ${name(horizons[0])}`,
            values: frames[0].outputs.map((o) => o.support),
            tone: "statistic",
          },
          {
            name: "Support, no decay",
            values: frames[3].outputs.map((o) => o.support),
            tone: "threshold",
          },
        ]}
      />
    </figure>
  );
}
