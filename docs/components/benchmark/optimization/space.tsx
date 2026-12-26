"use client";
import { useDeferredValue, useMemo, useState } from "react";
import { countSpace } from "@/lib/benchmark/optimize";
import {
  estimatedBytes,
  extras,
  spaceConstraints,
  spaceParameters,
  type Rules,
} from "@/lib/benchmark/space";

const all = [...spaceParameters, ...extras];
const format = (n: number) => n.toLocaleString("en-US");

export function ParameterSpace() {
  const [chosen, setChosen] = useState<Record<string, number[]>>(() =>
    Object.fromEntries(all.map((p) => [p.name, p.values.map((_, i) => i)])),
  );
  const [enabled, setEnabled] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(all.map((p) => [p.name, spaceParameters.includes(p)])),
  );
  const [rules, setRules] = useState<Rules>({
    sequential: true,
    queue: true,
    ladder: false,
    budgetGib: 0,
  });
  const state = useDeferredValue(
    useMemo(() => ({ chosen, enabled, rules }), [chosen, enabled, rules]),
  );
  const count = useMemo(() => {
    const parameters = all.map((p) => ({
      ...p,
      // A parameter that is not enabled stays at its first selected value.
      values: state.chosen[p.name]
        .map((i) => p.values[i])
        .slice(0, state.enabled[p.name] ? undefined : 1),
      active: p.name === "queue" && !state.rules.queue ? undefined : p.active,
    }));
    return countSpace(parameters, spaceConstraints(state.rules));
  }, [state]);
  const factors = all
    .filter((p) => enabled[p.name])
    .map((p) => chosen[p.name].length);
  const toggle = (name: string, i: number) => {
    const now = chosen[name];
    const next = now.includes(i)
      ? now.filter((x) => x !== i)
      : [...now, i].sort((a, b) => a - b);
    if (next.length) setChosen({ ...chosen, [name]: next });
  };
  const rejected = Object.values(count.rejected).reduce((a, b) => a + b, 0);
  const rule = (key: "sequential" | "queue" | "ladder", text: string) => (
    <label className="inline">
      <input
        type="checkbox"
        checked={rules[key]}
        onChange={(e) => setRules({ ...rules, [key]: e.target.checked })}
      />
      {text}
    </label>
  );
  return (
    <figure
      className="demo bench-opt not-prose"
      aria-label="Parameter space calculator"
    >
      <figcaption>
        <strong>Parameter space calculator</strong>
        <span className="illustrative">Illustrative data</span>
      </figcaption>
      <div className="body">
        <div className="space-grid">
          {all.map((p) => (
            <fieldset key={p.name}>
              <legend>
                <label>
                  <input
                    type="checkbox"
                    checked={enabled[p.name]}
                    onChange={(e) =>
                      setEnabled({ ...enabled, [p.name]: e.target.checked })
                    }
                  />{" "}
                  <code>{p.name}</code>
                </label>
              </legend>
              {p.values.map((v, i) => (
                <button
                  key={String(v)}
                  type="button"
                  aria-pressed={chosen[p.name].includes(i)}
                  disabled={!enabled[p.name]}
                  onClick={() => toggle(p.name, i)}
                >
                  {String(v)}
                </button>
              ))}
            </fieldset>
          ))}
        </div>
        <fieldset className="rules">
          <legend>Compatibility rules</legend>
          {rule("sequential", "Sequential execution requires one worker")}
          {rule("queue", "Queue capacity exists only for dedicated workers")}
          {rule(
            "ladder",
            "The workload's price range does not fit a dense ladder",
          )}
          <label className="inline">
            Memory budget for buffers
            <select
              value={rules.budgetGib}
              onChange={(e) =>
                setRules({ ...rules, budgetGib: Number(e.target.value) })
              }
            >
              <option value={0}>not applied</option>
              {[1, 4, 16, 64].map((g) => (
                <option key={g} value={g}>
                  {g} GiB
                </option>
              ))}
            </select>
          </label>
        </fieldset>
        <dl className="stats" aria-live="polite">
          <div>
            <dt>Cartesian product</dt>
            <dd data-testid="product">{format(count.product)}</dd>
          </div>
          <div>
            <dt>Merged as duplicates</dt>
            <dd data-testid="duplicates">{format(count.duplicates)}</dd>
          </div>
          <div>
            <dt>Rejected by a rule</dt>
            <dd data-testid="rejected">{format(rejected)}</dd>
          </div>
          <div>
            <dt>Valid distinct configurations</dt>
            <dd data-testid="valid">{format(count.valid)}</dd>
          </div>
        </dl>
        <p className="readout">
          Product of enabled value counts: {factors.join(" × ") || "1"} ={" "}
          {format(count.product)}. Rejections, attributed to the first rule that
          fails: sequential {format(count.rejected.sequential ?? 0)}, ladder{" "}
          {format(count.rejected.ladder ?? 0)}, memory{" "}
          {format(count.rejected.memory ?? 0)}.
        </p>
        <p className="takeaway">
          Conditional parameters (<code>zstd_level</code>,{" "}
          <code>gpu_chunk</code>) always exist only under their parent. The
          memory rule uses a proposed estimate, {estimatedBytes.formula}, with
          illustrative constants.
        </p>
      </div>
    </figure>
  );
}
