"use client";
import { useMemo, useState } from "react";
import {
  END,
  LEDGER,
  STEP,
  defaults,
  definitions,
  field,
  normalizations,
  references,
  replay,
  scenarioEvents,
  scenarioIds,
  scripts,
  unit,
  weightings,
  type Config,
  type Frame,
  type Row,
  type ScenarioId,
} from "@/lib/features/sr-lab";
import { Choice, Lines, Slider, format } from "../lab/shared";
import { Playback, usePlayback } from "./playback";

const layerNames = {
  liquidity: "Liquidity heatmap",
  absorption: "Absorption heatmap",
  zones: "Detected zones",
  candles: "Candles",
  line: "Mid-price",
  trades: "Executions",
  volume: "Volume profile",
  buy: "Aggressive buy profile",
  sell: "Aggressive sell profile",
  depth: "Current depth",
  history: "Historical depth",
  replenished: "Replenished size",
  withdrawn: "Withdrawn size",
  field: "Selected fields",
  output: "Feature output",
} as const;
type Layer = keyof typeof layerNames;

// A fixed price axis: its range does not depend on events still to come.
const LOW = 82;
const HIGH = 119;
const CELL = 12;
const HEIGHT = (HIGH - LOW + 1) * CELL;
const WIDTH = 660;
const AXIS = 34;
const PLOT = WIDTH - AXIS;
const y = (price: number) => (HIGH - price + 0.5) * CELL;
const x = (t: number) => AXIS + (t / END) * PLOT;

const entries = <T extends string>(o: Record<T, string>) =>
  Object.entries(o) as [T, string][];

function Market({
  frame,
  layers,
  width,
}: {
  frame: Frame;
  layers: Set<Layer>;
  width: number;
}) {
  const maxDepth = Math.max(
    1,
    ...frame.heat.flatMap((c) => [...c.bid.values(), ...c.ask.values()]),
  );
  const maxAbsorbed = Math.max(
    1,
    ...frame.heat.flatMap((c) => [...c.absorbed.values()]),
  );
  const column = (PLOT * STEP) / END;
  const cells = (
    map: Map<number, number>,
    i: number,
    tone: string,
    max: number,
  ) =>
    [...map]
      .filter(([p, v]) => v > 0 && p >= LOW && p <= HIGH)
      .map(([p, v]) => (
        <rect
          key={`${tone}${i}:${p}`}
          className={tone}
          x={AXIS + i * column}
          y={y(p) - CELL / 2}
          width={column}
          height={CELL}
          fillOpacity={0.08 + 0.72 * Math.sqrt(v / max)}
        />
      ));
  const mid = frame.mids.at(-1);
  return (
    <svg
      className="srl-market"
      viewBox={`0 0 ${WIDTH} ${HEIGHT + 16}`}
      role="img"
      aria-label={`Price against time up to second ${frame.t}. Mid-price ${format(mid)}, reference ${format(frame.reference)}, ${frame.zones.length} zones listed in the table below.`}
    >
      {[85, 90, 95, 100, 105, 110, 115].map((p) => (
        <g key={p}>
          <line className="zero" x1={AXIS} x2={WIDTH} y1={y(p)} y2={y(p)} />
          <text x={4} y={y(p) + 4}>
            {p}
          </text>
        </g>
      ))}
      {[0, 60, 120, 180, 240].map((t) => (
        <text key={t} x={x(t)} y={HEIGHT + 13}>
          {t} s
        </text>
      ))}
      {layers.has("liquidity") &&
        frame.heat.map((c, i) => [
          ...cells(c.bid, i, "srl-bid", maxDepth),
          ...cells(c.ask, i, "srl-ask", maxDepth),
        ])}
      {layers.has("absorption") &&
        frame.heat.map((c, i) =>
          cells(c.absorbed, i, "srl-absorbed", maxAbsorbed),
        )}
      {layers.has("zones") &&
        frame.zones.map((z) => (
          <g key={z.id} className={`srl-zone srl-${z.side}`}>
            <rect
              x={x(z.born)}
              width={Math.max(3, x(frame.t) - x(z.born))}
              y={y(z.upper) - CELL / 2}
              height={(z.upper - z.lower + 1) * CELL}
            />
            <text x={Math.min(x(z.born) + 2, WIDTH - 24)} y={y(z.upper) + 4}>
              {z.side === "support" ? "S" : "R"}
              {z.id}
            </text>
          </g>
        ))}
      {layers.has("candles") &&
        frame.candles.map((c) => {
          const centre = x(c.from + STEP / 2);
          const up = c.close >= c.open;
          return (
            <g
              key={c.from}
              className={up ? "srl-up" : "srl-down"}
              opacity={c.complete ? 1 : 0.5}
            >
              <line x1={centre} x2={centre} y1={y(c.high)} y2={y(c.low)} />
              <rect
                x={centre - column * 0.35}
                width={column * 0.7}
                y={y(Math.max(c.open, c.close))}
                height={Math.max(1.5, Math.abs(c.close - c.open) * CELL)}
              />
            </g>
          );
        })}
      {layers.has("trades") &&
        frame.trades
          .filter((e) => e.qty >= 4)
          .map((e, i) => (
            <circle
              key={i}
              className={e.side === 1 ? "srl-up" : "srl-down"}
              cx={x(e.t / 1000)}
              cy={y(e.price)}
              r={Math.sqrt(e.qty) * 0.6}
            />
          ))}
      {layers.has("line") && (
        <polyline
          className="srl-mid"
          points={frame.mids.map((p, t) => `${x(t)},${y(p)}`).join(" ")}
        />
      )}
      {frame.reference !== null && (
        <line
          className="srl-ref"
          x1={AXIS}
          x2={WIDTH}
          y1={y(frame.reference)}
          y2={y(frame.reference)}
        />
      )}
      <line
        className="cursor"
        x1={x(frame.t)}
        x2={x(frame.t)}
        y1={0}
        y2={HEIGHT}
      />
      <desc>Bucket width {width} ticks.</desc>
    </svg>
  );
}

function Profile({
  title,
  rows,
  width,
  parts,
}: {
  title: string;
  rows: Row[];
  width: number;
  parts: { tone: string; value: (row: Row) => number | null }[];
}) {
  const shown = rows.filter(
    (r) => r.price + width - 1 >= LOW && r.price <= HIGH,
  );
  const max = Math.max(
    0,
    ...shown.flatMap((r) => parts.map((p) => p.value(r) ?? 0)),
  );
  return (
    <figure className="srl-profile">
      <figcaption>{title}</figcaption>
      <svg
        viewBox={`0 0 90 ${HEIGHT + 16}`}
        role="img"
        aria-label={`${title} by price; largest value ${format(max)}`}
      >
        {shown.map((r) => {
          const top = y(r.price + width - 1) - CELL / 2;
          return parts.map((part, k) => {
            const value = part.value(r);
            const h = (width * CELL) / parts.length;
            return value === null ? (
              <rect
                key={`${r.price}:${k}`}
                className="srl-unknown"
                x={0}
                y={top + k * h}
                width={3}
                height={h - 1}
              />
            ) : (
              <rect
                key={`${r.price}:${k}`}
                className={part.tone}
                x={0}
                y={top + k * h}
                width={max > 0 ? (value / max) * 88 : 0}
                height={Math.max(1, h - 1)}
              />
            );
          });
        })}
        <text x={0} y={HEIGHT + 13}>
          max {format(max)}
        </text>
      </svg>
    </figure>
  );
}

export default function Laboratory() {
  const [scenario, setScenario] = useState<ScenarioId>("G");
  const [config, setConfig] = useState<Config>(defaults);
  const [layers, setLayers] = useState<Set<Layer>>(
    new Set([
      "liquidity",
      "zones",
      "line",
      "trades",
      "volume",
      "depth",
      "replenished",
      "withdrawn",
      "field",
      "output",
    ]),
  );
  const play = usePlayback(END, 200);
  const events = useMemo(() => scenarioEvents(scenario), [scenario]);
  const frame = useMemo(
    () => replay(events, play.t, config),
    [events, play.t, config],
  );
  const set = (next: Partial<Config>) => setConfig((c) => ({ ...c, ...next }));
  const toggle = (layer: Layer) =>
    setLayers((old) => {
      const next = new Set(old);
      if (!next.delete(layer)) next.add(layer);
      return next;
    });
  const w = config.width;
  const last = frame.outputs.at(-1);
  const supports = frame.zones.filter((z) => z.side === "support");
  const resistances = frame.zones.filter((z) => z.side === "resistance");
  const ref = frame.reference;
  const nearSupport = supports.at(-1);
  const nearResistance = resistances[0];
  const mixed =
    config.normalization === "share" &&
    unit(config.support) !== unit(config.resistance);
  return (
    <figure
      className="lab feat flab srl not-prose"
      aria-label="Spatial support and resistance laboratory"
    >
      <figcaption>
        <strong>Spatial support and resistance laboratory</strong>
        <span className="illustrative">Illustrative scenarios</span>
      </figcaption>
      <div className="lab-controls">
        <Choice
          label="Scenario"
          value={scenario}
          options={scenarioIds.map((id) => [id, scripts[id].name])}
          onChange={setScenario}
        />
        <p className="srl-shows">{scripts[scenario].shows}</p>
      </div>
      <Playback play={play} last={END} unit="Second" />
      <details className="lab-settings" open>
        <summary>Feature configuration</summary>
        <div className="lab-controls">
          <Choice
            label="Support definition"
            value={config.support}
            options={entries(definitions)}
            onChange={(support) => set({ support })}
          />
          <Choice
            label="Resistance definition"
            value={config.resistance}
            options={entries(definitions)}
            onChange={(resistance) => set({ resistance })}
          />
          <Choice
            label="Memory half-life"
            value={String(config.halfLife)}
            options={[
              ["10", "10 s"],
              ["30", "30 s"],
              ["60", "1 min"],
              ["120", "2 min"],
              ["300", "5 min"],
              ["900", "15 min"],
              ["null", "No decay"],
            ]}
            onChange={(v) => set({ halfLife: v === "null" ? null : Number(v) })}
          />
          <Choice
            label="Historical window"
            value={String(config.window)}
            options={[
              ["0", "Since the start"],
              ["30", "Last 30 s"],
              ["60", "Last 60 s"],
              ["150", "Last 150 s"],
            ]}
            onChange={(v) => set({ window: Number(v) })}
          />
          <Choice
            label="Spatial resolution"
            value={String(config.width)}
            options={[
              ["1", "1 tick"],
              ["2", "2 ticks"],
              ["5", "5 ticks"],
            ]}
            onChange={(v) => set({ width: Number(v) })}
          />
          <Choice
            label="Reference price"
            value={config.reference}
            options={entries(references)}
            onChange={(reference) => set({ reference })}
          />
          <Choice
            label="Distance weighting"
            value={config.weighting}
            options={entries(weightings)}
            onChange={(weighting) => set({ weighting })}
          />
          <Slider
            label="Distance scale (ticks)"
            value={config.scale}
            min={1}
            max={20}
            onChange={(scale) => set({ scale })}
          />
          <Choice
            label="Normalization"
            value={config.normalization}
            options={entries(normalizations)}
            onChange={(normalization) => set({ normalization })}
          />
          <Slider
            label="Zone threshold (share of side maximum)"
            value={config.theta}
            min={0.1}
            max={1}
            step={0.05}
            onChange={(theta) => set({ theta })}
          />
          <Slider
            label="Zones kept per side"
            value={config.zones}
            min={1}
            max={6}
            onChange={(zones) => set({ zones })}
          />
        </div>
      </details>
      <fieldset className="srl-layers">
        <legend>Layers</legend>
        {entries(layerNames).map(([key, name]) => (
          <label key={key}>
            <input
              type="checkbox"
              checked={layers.has(key)}
              onChange={() => toggle(key)}
            />
            {name}
          </label>
        ))}
      </fieldset>
      <div className="flab-scroll" tabIndex={0}>
        <div className="srl-panels">
          <Market frame={frame} layers={layers} width={w} />
          {layers.has("volume") && (
            <Profile
              title="Volume"
              rows={frame.rows}
              width={w}
              parts={[{ tone: "srl-neutral", value: (r) => r.buy + r.sell }]}
            />
          )}
          {layers.has("buy") && (
            <Profile
              title="Buys"
              rows={frame.rows}
              width={w}
              parts={[{ tone: "srl-up", value: (r) => r.buy }]}
            />
          )}
          {layers.has("sell") && (
            <Profile
              title="Sells"
              rows={frame.rows}
              width={w}
              parts={[{ tone: "srl-down", value: (r) => r.sell }]}
            />
          )}
          {layers.has("depth") && (
            <Profile
              title="Depth now"
              rows={frame.rows}
              width={w}
              parts={[
                { tone: "srl-bid", value: (r) => r.bid },
                { tone: "srl-ask", value: (r) => r.ask },
              ]}
            />
          )}
          {layers.has("history") && (
            <Profile
              title="Depth history"
              rows={frame.rows}
              width={w}
              parts={[
                { tone: "srl-bid", value: (r) => r.histBid },
                { tone: "srl-ask", value: (r) => r.histAsk },
              ]}
            />
          )}
          {(["replenished", "withdrawn"] as const).map(
            (kind) =>
              layers.has(kind) && (
                <Profile
                  key={kind}
                  title={`${layerNames[kind].split(" ")[0]} ${LEDGER}s`}
                  rows={frame.rows}
                  width={w}
                  parts={(["bid", "ask"] as const).map((side) => ({
                    tone: `srl-${side}`,
                    value: (r: Row) =>
                      Array.from(
                        { length: w },
                        (_, i) =>
                          frame.flows[side].get(r.price + i)?.[kind] ?? 0,
                      ).reduce((a, b) => a + b, 0),
                  }))}
                />
              ),
          )}
          {layers.has("field") && (
            <Profile
              title="Fields S / R"
              rows={frame.rows}
              width={w}
              parts={[
                {
                  tone: "srl-bid",
                  value: (r) =>
                    ref !== null && r.mid < ref
                      ? field(r, "support", config.support)
                      : 0,
                },
                {
                  tone: "srl-ask",
                  value: (r) =>
                    ref !== null && r.mid > ref
                      ? field(r, "resistance", config.resistance)
                      : 0,
                },
              ]}
            />
          )}
        </div>
      </div>
      <p className="feat-note">
        Blue cells and bars are bids or the support side, red are asks or the
        resistance side, gold marks absorbed volume and the reference line. A
        short grey mark means the price is not covered by the published book,
        which is not zero. Executions consume displayed size; replenishment and
        withdrawal are separate events, and size that leaves or enters the
        published range is neither. Zone bands start at the second their
        identity was first emitted. Circles show executions of at least 4 units.
      </p>
      <dl className="srl-values">
        <div>
          <dt>Support output</dt>
          <dd>{format(last?.support)}</dd>
        </div>
        <div>
          <dt>Resistance output</dt>
          <dd>{format(last?.resistance)}</dd>
        </div>
        <div>
          <dt>Reference</dt>
          <dd>{format(ref)}</dd>
        </div>
        <div>
          <dt>Ticks to nearest support</dt>
          <dd>
            {nearSupport && ref !== null
              ? format(ref - nearSupport.upper)
              : "—"}
          </dd>
        </div>
        <div>
          <dt>Ticks to nearest resistance</dt>
          <dd>
            {nearResistance && ref !== null
              ? format(nearResistance.lower - ref)
              : "—"}
          </dd>
        </div>
      </dl>
      <dl className="srl-values">
        {(["bid", "ask"] as const).map((side) => {
          // The price of this side that traded most in the ledger window.
          const busiest = [...frame.flows[side]].sort(
            (a, b) => b[1].executed - a[1].executed,
          )[0];
          const shown = frame.rows.length && busiest && busiest[1].executed > 0;
          return (
            <div key={side}>
              <dt>
                Busiest {side}
                {shown ? ` ${busiest[0]}` : ""}, last {LEDGER} s
              </dt>
              <dd>
                {shown
                  ? `${format(busiest[1].executed)} executed, ${format(busiest[1].replenished)} replenished, ${format(busiest[1].withdrawn)} withdrawn`
                  : "—"}
              </dd>
            </div>
          );
        })}
      </dl>
      {mixed && (
        <p role="alert">
          A share needs both sides in one unit: executed quantity and displayed
          size are not added.
        </p>
      )}
      {layers.has("output") && (
        <Lines
          label="Support and resistance outputs at successive 5 second boundaries"
          series={[
            {
              name: "Support",
              values: frame.outputs.map((o) => o.support),
              tone: "statistic",
            },
            {
              name: "Resistance",
              values: frame.outputs.map((o) => o.resistance),
              tone: "threshold",
            },
          ]}
        />
      )}
      <div className="table-scroll" tabIndex={0}>
        <table>
          <caption>Zones at second {frame.t}</caption>
          <thead>
            <tr>
              <th>Zone</th>
              <th>Side</th>
              <th>Bounds</th>
              <th>Weighted center</th>
              <th>Width (ticks)</th>
              <th>Peak</th>
              <th>Integrated</th>
              <th>Age (s)</th>
              <th>Visits since emitted</th>
            </tr>
          </thead>
          <tbody>
            {frame.zones.map((z) => (
              <tr key={z.id}>
                <td>
                  {z.side === "support" ? "S" : "R"}
                  {z.id}
                </td>
                <td>{z.side}</td>
                <td>
                  {z.lower} to {z.upper}
                </td>
                <td>{format(z.weighted)}</td>
                <td>{z.width}</td>
                <td>{format(z.peak)}</td>
                <td>{format(z.mass)}</td>
                <td>{frame.t - z.born}</td>
                <td>{z.visits}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </figure>
  );
}
