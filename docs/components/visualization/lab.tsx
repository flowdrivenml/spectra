"use client";
import { useEffect, useMemo, useState, type ComponentType } from "react";
import {
  defaultParams,
  generate,
  replay,
  scenarios,
  STEPS,
  type Injection,
  type Params,
  type ScenarioId,
} from "@/lib/visualization";
import {
  amplitudes,
  scales,
  type Amplitude,
  type Scale,
} from "@/lib/visualization-theme";
import { Playback, usePlayback } from "../features/sr-lab/playback";
import { Select, type Options, type ViewProps } from "./shared";
import * as v from "./views";
import * as n from "./views-new";

type View = {
  title: string;
  Component: ComponentType<ViewProps>;
  scenario: ScenarioId;
  /** Shared settings this view responds to. */
  uses?: (keyof Options)[];
  /** Show both twins side by side when a twin scenario is chosen. */
  twins?: boolean;
  novel?: boolean;
  page: string;
};
const field: (keyof Options)[] = [
  "resolution",
  "binning",
  "amplitude",
  "scale",
];

export const views = {
  memory: {
    title: "Historical liquidity memory",
    Component: v.Memory,
    scenario: "twin-churn",
    uses: [...field, "halfLife"],
    twins: true,
    page: "liquidity-memory-field",
  },
  lifetimes: {
    title: "Liquidity persistence",
    Component: v.Lifetimes,
    scenario: "twin-churn",
    twins: true,
    page: "liquidity-lifetimes",
  },
  flow: {
    title: "Liquidity flow",
    Component: v.Flow,
    scenario: "withdrawal",
    page: "liquidity-flow",
  },
  pressure: {
    title: "Aggressive execution pressure",
    Component: v.Pressure,
    scenario: "regime",
    uses: [...field, "halfLife"],
    page: "execution-pressure-field",
  },
  absorption: {
    title: "Absorption and price response",
    Component: v.Absorption,
    scenario: "replenish",
    page: "absorption-response",
  },
  phase: {
    title: "Pressure and response phase space",
    Component: v.PhaseSpace,
    scenario: "regime",
    page: "pressure-response-phase-space",
  },
  clocks: {
    title: "Multi-clock divergence",
    Component: v.Clocks,
    scenario: "churn",
    page: "multi-clock",
  },
  trajectories: {
    title: "Market-state trajectories",
    Component: v.Trajectories,
    scenario: "regime",
    page: "state-trajectories",
  },
  recurrence: {
    title: "Market recurrence",
    Component: v.Recurrence,
    scenario: "cycle",
    page: "recurrence",
  },
  fingerprints: {
    title: "State fingerprints",
    Component: v.Fingerprints,
    scenario: "regime",
    page: "state-fingerprints",
  },
  raster: {
    title: "Feature activation raster",
    Component: v.Raster,
    scenario: "regime",
    page: "activation-raster",
  },
  analogues: {
    title: "Historical analogues",
    Component: v.Analogues,
    scenario: "cycle",
    page: "analogue-explorer",
  },
  counterexamples: {
    title: "Counterexamples",
    Component: v.Counterexamples,
    scenario: "regime",
    page: "counterexample-explorer",
  },
  surface: {
    title: "Three-dimensional surface and its flat forms",
    Component: v.Surface,
    scenario: "cycle",
    uses: ["resolution", "amplitude", "scale"],
    page: "three-dimensional",
  },
  zones: {
    title: "Multi-scale support and resistance",
    Component: v.Zones,
    scenario: "cycle",
    page: "multi-scale-zones",
  },
  refill: {
    title: "Refill record section",
    Component: n.RecordSection,
    scenario: "replenish",
    novel: true,
    page: "refill-record-section",
  },
  levels: {
    title: "Level persistence diagram",
    Component: n.LevelDiagram,
    scenario: "twin-churn",
    uses: ["halfLife"],
    twins: true,
    novel: true,
    page: "level-diagram",
  },
  barcode: {
    title: "Depth persistence barcode",
    Component: n.Barcode,
    scenario: "regime",
    novel: true,
    page: "depth-barcode",
  },
  cadence: {
    title: "Cadence spectrogram",
    Component: n.Cadence,
    scenario: "cycle",
    uses: ["scale"],
    novel: true,
    page: "cadence-spectrogram",
  },
  river: {
    title: "Depth budget river",
    Component: n.River,
    scenario: "withdrawal",
    novel: true,
    page: "depth-budget-river",
  },
  hysteresis: {
    title: "Impact hysteresis loop",
    Component: n.Hysteresis,
    scenario: "cycle",
    novel: true,
    page: "impact-hysteresis",
  },
  schlieren: {
    title: "Book schlieren",
    Component: n.Schlieren,
    scenario: "withdrawal",
    uses: ["amplitude", "scale"],
    novel: true,
    page: "book-schlieren",
  },
  pyramid: {
    title: "Liquidity age pyramid",
    Component: n.Pyramid,
    scenario: "twin-churn",
    twins: true,
    novel: true,
    page: "age-pyramid",
  },
  isochrones: {
    title: "Execution isochrones",
    Component: n.Isochrones,
    scenario: "regime",
    uses: ["scale"],
    novel: true,
    page: "execution-isochrones",
  },
  phasefold: {
    title: "Phase-folded execution dial",
    Component: n.PhaseFold,
    scenario: "cycle",
    novel: true,
    page: "phase-folded-dial",
  },
  triggered: {
    title: "Trade-triggered book average",
    Component: n.Triggered,
    scenario: "replenish",
    uses: ["amplitude"],
    novel: true,
    page: "trade-triggered-book",
  },
  correlogram: {
    title: "Flow and response correlogram",
    Component: n.Correlogram,
    scenario: "regime",
    novel: true,
    page: "flow-response-correlogram",
  },
} satisfies Record<string, View>;
export type ViewId = keyof typeof views;

const defaults: Options = {
  resolution: 1,
  halfLife: 20,
  binning: 1,
  amplitude: "sqrt",
  scale: "sequential",
};
const other = {
  "twin-persistent": "twin-churn",
  "twin-churn": "twin-persistent",
} as const;

function Panel({
  view,
  params,
  t,
  o,
}: {
  view: View;
  params: Params;
  t: number;
  o: Options;
}) {
  const events = useMemo(() => generate(params), [params]);
  const market = useMemo(() => replay(events, t), [events, t]);
  return <view.Component events={events} {...market} t={t} o={o} />;
}

function Range({
  label,
  value,
  min,
  max,
  step,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (v: number) => void;
}) {
  return (
    <label>
      <span>
        {label}: <b>{value}</b>
      </span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
      />
    </label>
  );
}

function Workbench({ id, full }: { id: ViewId; full: boolean }) {
  const view: View = views[id];
  const [params, setParams] = useState(() => defaultParams(view.scenario));
  const [o, setOptions] = useState(defaults);
  const play = usePlayback(STEPS - 1, STEPS - 1);
  const [size, setSize] = useState(30);
  const set = (next: Partial<Params>) => setParams((p) => ({ ...p, ...next }));
  const option = (next: Partial<Options>) =>
    setOptions((p) => ({ ...p, ...next }));
  const has = (key: keyof Options) => view.uses?.includes(key);
  const inject = (kind: Injection["kind"]) =>
    set({
      injections: [...params.injections, { step: play.t, kind, size }],
    });
  const twin =
    view.twins && params.scenario in other
      ? other[params.scenario as keyof typeof other]
      : null;
  return (
    <>
      <div className="lab-controls">
        <Select
          label="Scenario (illustrative data)"
          value={params.scenario}
          options={Object.entries(scenarios) as [ScenarioId, string][]}
          onChange={(scenario) => {
            set({ scenario, injections: [], response: null });
          }}
        />
        {has("resolution") && (
          <Select
            label="Price resolution"
            value={o.resolution}
            options={[
              [1, "1 tick"],
              [2, "2 ticks"],
              [4, "4 ticks"],
            ]}
            onChange={(resolution) => option({ resolution })}
          />
        )}
        {has("binning") && (
          <Select
            label="Time aggregation"
            value={o.binning}
            options={[
              [1, "1 s"],
              [2, "2 s"],
              [5, "5 s"],
            ]}
            onChange={(binning) => option({ binning })}
          />
        )}
        {has("halfLife") && (
          <Select
            label="Memory half-life"
            value={o.halfLife}
            options={[
              [5, "5 s"],
              [20, "20 s"],
              [60, "60 s"],
            ]}
            onChange={(halfLife) => option({ halfLife })}
          />
        )}
        {has("amplitude") && (
          <Select
            label="Magnitude scaling"
            value={o.amplitude}
            options={Object.entries(amplitudes) as [Amplitude, string][]}
            onChange={(amplitude) => option({ amplitude })}
          />
        )}
        {has("scale") && (
          <Select
            label="Colour scale"
            value={o.scale}
            options={Object.entries(scales) as [Scale, string][]}
            onChange={(scale) => option({ scale })}
          />
        )}
      </div>
      <Playback play={play} last={STEPS - 1} unit="Second" />
      <details className="lab-settings" open={full}>
        <summary>Change the market</summary>
        <div className="lab-params">
          <Range
            label="Aggressive trade size ×"
            value={params.aggression}
            min={0.25}
            max={2.5}
            step={0.25}
            onChange={(aggression) => set({ aggression })}
          />
          <Range
            label="Resting liquidity ×"
            value={params.resting}
            min={0.5}
            max={2}
            step={0.25}
            onChange={(resting) => set({ resting })}
          />
          <Select
            label="Book response (share replenished)"
            value={params.response ?? -1}
            options={[
              [-1, "Scenario default"],
              [0, "None"],
              [0.25, "25%"],
              [0.5, "50%"],
              [0.75, "75%"],
              [1, "All"],
            ]}
            onChange={(r) => set({ response: r < 0 ? null : r })}
          />
        </div>
        <div className="lab-controls">
          <Range
            label="Event size"
            value={size}
            min={5}
            max={60}
            step={5}
            onChange={setSize}
          />
          <button type="button" onClick={() => inject("buy")}>
            Add buy here
          </button>
          <button type="button" onClick={() => inject("sell")}>
            Add sell here
          </button>
          <button type="button" onClick={() => inject("pull-ask")}>
            Pull offers here
          </button>
          <button type="button" onClick={() => inject("pull-bid")}>
            Pull bids here
          </button>
          <button
            type="button"
            onClick={() => {
              setParams(defaultParams(params.scenario));
              setOptions(defaults);
            }}
          >
            Restore
          </button>
        </div>
        {params.injections.length > 0 && (
          <p className="viz-note">
            Added:{" "}
            {params.injections
              .map((i) => `${i.kind} ${i.size} at ${i.step} s`)
              .join(", ")}
            . Press Play from an earlier second to watch it arrive.
          </p>
        )}
      </details>
      {twin ? (
        <div className="viz-pair">
          {[params.scenario, twin].map((scenario) => (
            <div key={scenario} className="viz-twin">
              <h4>{scenarios[scenario]}</h4>
              <Panel
                view={view}
                params={{ ...params, scenario }}
                t={play.t}
                o={o}
              />
            </div>
          ))}
        </div>
      ) : (
        <Panel view={view} params={params} t={play.t} o={o} />
      )}
    </>
  );
}

const Fallback = () => (
  <noscript>
    This demonstration needs JavaScript. The definitions and limitations on the
    page do not depend on it.
  </noscript>
);

/** One view, embedded on its own page. */
export function VizDemo({ view }: { view: ViewId }) {
  if (!Object.hasOwn(views, view)) throw Error("Unknown view " + view);
  return (
    <figure className="lab viz" data-view={view}>
      <figcaption>
        <strong>{views[view].title}</strong>
        <span>Illustrative data, computed in your browser</span>
      </figcaption>
      <Fallback />
      <Workbench id={view} full={false} />
    </figure>
  );
}

export function VisualizationLab() {
  const [id, setId] = useState<ViewId>("memory");
  // A page may be opened on a particular view: laboratory/?view=recurrence
  useEffect(() => {
    const wanted = new URLSearchParams(window.location.search).get("view");
    if (wanted && Object.hasOwn(views, wanted)) setId(wanted as ViewId);
  }, []);
  const entries = Object.entries(views) as [ViewId, View][];
  return (
    <figure className="lab viz" data-view={id}>
      <figcaption>
        <strong>Experimental Visualization Laboratory</strong>
        <span>Illustrative data, computed in your browser</span>
      </figcaption>
      <Fallback />
      <div className="lab-controls">
        <label>
          Visualization method
          <select value={id} onChange={(e) => setId(e.target.value as ViewId)}>
            {[false, true].map((novel) => (
              <optgroup
                key={String(novel)}
                label={novel ? "New concepts" : "Specified concepts"}
              >
                {entries
                  .filter(([, view]) => !!view.novel === novel)
                  .map(([key, view]) => (
                    <option key={key} value={key}>
                      {view.title}
                    </option>
                  ))}
              </optgroup>
            ))}
          </select>
        </label>
        <a href={`../experimental/${views[id].page}/`}>
          Definition and limitations
        </a>
      </div>
      <Workbench key={id} id={id} full />
    </figure>
  );
}
