"use client";
import { useMemo, useRef, useState, type KeyboardEvent } from "react";
import {
  baselineConfig,
  changes,
  choices,
  components,
  configKey,
  history,
  evaluate,
  normalize,
  stageTimes,
  study,
  workloads,
  type Key,
  type Workload,
} from "@/data/benchmark/explorer";
import {
  best,
  bestSoFar,
  eligible,
  exportDataset,
  limits,
  objectiveKeys,
  objectives,
  paretoFront,
  parseImport,
  statusNames,
  type Config,
  type Dataset,
  type Objective,
  type Result,
} from "@/lib/benchmark/optimize";
import { Badge, Bars, Lines, colors, describe, num, show } from "./charts";
import { ObjectiveSelect, ParetoView } from "./pareto";

const views = [
  "Overview",
  "Components",
  "Sensitivity",
  "History",
  "Pareto",
  "Pipeline",
  "Inspector",
  "Regressions",
] as const;
type View = (typeof views)[number];

interface Shared {
  data: Dataset;
  /** Absent for imported files: model sweeps need the synthetic model. */
  workload?: Workload;
  result: Result;
  select: (id: string, view?: View) => void;
}

const median = (values: number[]) => {
  const s = [...values].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

function Overview({ data, select }: Shared) {
  const ok = eligible(data.results);
  const count = (s: string) =>
    data.results.filter((r) => r.status === s).length;
  const winners: [string, Objective][] = [
    ["Highest throughput", "throughput"],
    ["Lowest memory", "memory_mib"],
    ["Lowest p99 latency", "p99_us"],
    ["Lowest CPU cost", "core_seconds"],
  ];
  return (
    <>
      <dl className="stats">
        <div>
          <dt>Trials recorded</dt>
          <dd data-testid="total">{data.results.length}</dd>
        </div>
        <div>
          <dt>Eligible for ranking</dt>
          <dd data-testid="valid">{ok.length}</dd>
        </div>
        <div>
          <dt>Not eligible</dt>
          <dd data-testid="not-valid">{data.results.length - ok.length}</dd>
        </div>
        <div>
          <dt>Non-dominated (four objectives)</dt>
          <dd>{paretoFront(ok, objectiveKeys).length}</dd>
        </div>
      </dl>
      <div className="scroll" tabIndex={0}>
        <table>
          <thead>
            <tr>
              <th>Best eligible result</th>
              <th>Value</th>
              <th>Trial</th>
              <th>Configuration</th>
            </tr>
          </thead>
          <tbody>
            {winners.map(([label, key]) => {
              const r = best(ok, key);
              return (
                <tr key={key}>
                  <td>{label}</td>
                  <td>{r ? show(r.metrics[key], key) : "none"}</td>
                  <td>
                    {r && (
                      <button
                        type="button"
                        onClick={() => select(r.id, "Inspector")}
                      >
                        {r.id}
                      </button>
                    )}
                  </td>
                  <td className="wrap">{r && describe(r.config)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <h4>Trials by status</h4>
      <Bars
        rows={statusNames.map((s) => ({
          label: s,
          value: count(s),
          text: String(count(s)),
          color: s === "ok" ? colors[0] : "var(--coral)",
        }))}
      />
    </>
  );
}

function Components({ data, workload, result }: Shared) {
  const [component, setComponent] = useState<string>("orderbook");
  const [key, setKey] = useState<Objective>("throughput");
  const ok = eligible(data.results);
  const implementations = workload
    ? [...choices[component as Key]].map(String)
    : [
        ...new Set(
          data.results
            .filter((r) => component in r.config)
            .map((r) => String(r.config[component])),
        ),
      ];
  const names = workload
    ? [...components]
    : [...new Set(data.results.flatMap((r) => Object.keys(r.config)))];
  const rows = implementations.map((value) => {
    if (workload) {
      // The same trial rules decide eligibility here as in the study.
      const trial = evaluate(
        { ...result.config, [component]: value },
        workload,
        value,
      );
      return {
        value,
        metric: trial.metrics?.[key],
        note: trial.reason ?? "matched: only this component differs",
      };
    }
    const group = ok.filter((r) => String(r.config[component]) === value);
    return {
      value,
      metric: group.length
        ? median(group.map((r) => r.metrics[key]))
        : undefined,
      note: "median of " + group.length + " eligible results",
    };
  });
  return (
    <>
      <div className="controls">
        <label>
          Component
          <select
            value={component}
            onChange={(e) => setComponent(e.target.value)}
          >
            {names.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </label>
        <ObjectiveSelect label="Metric" value={key} onChange={setKey} />
      </div>
      <p>
        {workload
          ? "All other parameters are held at those of trial " +
            result.id +
            ": " +
            describe(result.config) +
            ". The values are model evaluations, not stored trials."
          : "Marginal medians over the imported results. Other parameters differ between groups, so this is not a controlled comparison."}{" "}
        {objectives[key].goal === "max" ? "Longer" : "Shorter"} bars are better.
      </p>
      <Bars
        rows={rows.map((r, i) => ({
          label: r.value,
          value: (r.metric ?? 0) * objectives[key].scale,
          text: r.metric === undefined ? "not ranked" : show(r.metric, key),
          color: colors[i % 3],
        }))}
      />
      <ul>
        {rows.map((r) => (
          <li key={r.value}>
            {r.value}: {r.note}
          </li>
        ))}
      </ul>
    </>
  );
}

const sweeps = {
  workers: ["Worker count", "throughput", "scheduler"],
  batch: ["Batch size", "p99_us", "scheduler"],
  queue: ["Queue capacity (dedicated workers)", "memory_mib", "layout"],
  depth: ["Order book depth", "book", "orderbook"],
  states: ["Feature states", "time", "backend"],
} as const;
type Sweep = keyof typeof sweeps;

function ModelSweep({
  workload,
  config,
}: {
  workload: Workload;
  config: Config;
}) {
  const [id, setId] = useState<Sweep>("workers");
  const [label, metric, component] = sweeps[id];
  const x: number[] =
    id === "depth"
      ? [10, 50, 100, 500, 1000, 5000]
      : id === "states"
        ? [32, 64, 128, 256, 512, 1024, 4096]
        : [...choices[id]];
  const series = choices[component as Key].map(String).map((name) => ({
    name,
    values: x.map((value) => {
      let c: Config = { ...config, [component]: name };
      let w = workload;
      if (id === "depth") w = { ...w, depth: value };
      else if (id === "states") w = { ...w, states: value };
      else c[id] = value;
      if (id === "queue") c.scheduler = "dedicated";
      const trial = evaluate(c, w, name);
      if (!trial.metrics) return null;
      if (metric === "book") return stageTimes(trial.config, w).book;
      if (metric === "time") return w.events / trial.metrics.throughput;
      return trial.metrics[metric] * objectives[metric].scale;
    }),
  }));
  const unit =
    metric === "book"
      ? "Book update, ns/event"
      : metric === "time"
        ? "Processing time, s"
        : objectives[metric].label + ", " + objectives[metric].unit;
  return (
    <>
      <div className="controls">
        <label>
          Sweep
          <select value={id} onChange={(e) => setId(e.target.value as Sweep)}>
            {Object.entries(sweeps).map(([k, [name]]) => (
              <option key={k} value={k}>
                {name}
              </option>
            ))}
          </select>
        </label>
      </div>
      <p>
        One factor at a time around {describe(config)}, one line per {component}
        . Missing points are trials that would not be eligible. A one-factor
        sweep shows no interactions between the other parameters.
      </p>
      <Lines
        title={
          label + " against " + unit.charAt(0).toLowerCase() + unit.slice(1)
        }
        categories={x}
        series={series}
        xLabel={label}
        yLabel={unit}
        log={metric === "p99_us" || metric === "time"}
      />
    </>
  );
}

function ImportedSweep({ data }: { data: Dataset }) {
  const names = [
    ...new Set(data.results.flatMap((r) => Object.keys(r.config))),
  ];
  const [name, setName] = useState(names[0] ?? "");
  const [key, setKey] = useState<Objective>("throughput");
  const ok = eligible(data.results);
  const values = [
    ...new Set(ok.flatMap((r) => (name in r.config ? [r.config[name]] : []))),
  ].sort((a, b) =>
    typeof a === "number" && typeof b === "number"
      ? a - b
      : String(a).localeCompare(String(b)),
  );
  return (
    <>
      <div className="controls">
        <label>
          Parameter
          <select value={name} onChange={(e) => setName(e.target.value)}>
            {names.map((n) => (
              <option key={n}>{n}</option>
            ))}
          </select>
        </label>
        <ObjectiveSelect label="Metric" value={key} onChange={setKey} />
      </div>
      <p>
        Marginal median per value over imported eligible results. Other
        parameters vary with it, so this is association, not effect.
      </p>
      <Lines
        title={"Median " + objectives[key].label + " by " + name}
        categories={values.map(String)}
        series={[
          {
            name: "median",
            values: values.map(
              (v) =>
                median(
                  ok
                    .filter((r) => r.config[name] === v)
                    .map((r) => r.metrics[key]),
                ) * objectives[key].scale,
            ),
          },
        ]}
        xLabel={name}
        yLabel={objectives[key].unit}
      />
    </>
  );
}

const Sensitivity = ({ data, workload, result }: Shared) =>
  workload ? (
    <ModelSweep
      workload={workload}
      config={result.status === "ok" ? result.config : baselineConfig}
    />
  ) : (
    <ImportedSweep data={data} />
  );

function History({ data, select, result }: Shared) {
  const [key, setKey] = useState<Objective>("throughput");
  const rows = data.results;
  const ok = eligible(rows);
  const trace = bestSoFar(rows, key);
  const values = ok.map((r) => Math.log(r.metrics[key]));
  const lo = Math.min(...values);
  const span = Math.max(...values) - lo || 1;
  const x = (i: number) => 40 + (i / Math.max(1, rows.length - 1)) * 590;
  const y = (v: number) => 210 - ((Math.log(v) - lo) / span) * 190;
  const names = [...new Set(rows.flatMap((r) => Object.keys(r.config)))];
  return (
    <>
      <div className="controls">
        <ObjectiveSelect label="Objective" value={key} onChange={setKey} />
      </div>
      <div className="bench-chart">
        <p className="chart-title">
          Trials in order: eligible values (points), best so far (line),
          ineligible trials below (upper ticks failed or rejected, lower ticks
          pruned). Vertical axis logarithmic.
        </p>
        <div className="scroll">
          <svg
            viewBox="0 0 640 260"
            role="img"
            aria-label={"Optimization history of " + objectives[key].label}
          >
            <text x={4} y={12}>
              {objectives[key].label}, {objectives[key].unit}
            </text>
            <polyline
              fill="none"
              stroke="var(--gold)"
              strokeWidth={2}
              points={trace
                .flatMap((v, i) =>
                  v === null ? [] : [x(i) + "," + y(v as number)],
                )
                .join(" ")}
            />
            {rows.map((r, i) => (
              <g
                key={r.id}
                className="point"
                onClick={() => select(r.id, "Inspector")}
              >
                <title>
                  {r.id +
                    ": " +
                    (r.metrics ? show(r.metrics[key], key) : r.status)}
                </title>
                {r.status === "ok" && r.metrics ? (
                  <circle
                    cx={x(i)}
                    cy={y(r.metrics[key])}
                    r={r.id === result.id ? 6 : 3}
                    fill="var(--blue)"
                  />
                ) : (
                  <rect
                    x={x(i) - 1.5}
                    y={r.status === "pruned" ? 232 : 220}
                    width={3}
                    height={10}
                    fill={
                      r.status === "pruned" ? "var(--orange)" : "var(--coral)"
                    }
                  />
                )}
              </g>
            ))}
            <text x={40} y={255}>
              trial 1
            </text>
            <text x={630} y={255} textAnchor="end">
              trial {rows.length}
            </text>
          </svg>
        </div>
      </div>
      <p>
        {rows.filter((r) => r.status === "pruned").length} pruned,{" "}
        {rows.filter((r) => r.status !== "ok" && r.status !== "pruned").length}{" "}
        failed or rejected. Best eligible value after the last trial:{" "}
        {trace.at(-1) == null ? "none" : show(trace.at(-1)!, key)}. A flat line
        means no improvement was observed, not that the optimum was reached.
      </p>
      <h4>Search-space coverage</h4>
      <div className="scroll" tabIndex={0}>
        <table>
          <thead>
            <tr>
              <th>Parameter</th>
              <th>Trials per value</th>
            </tr>
          </thead>
          <tbody>
            {names.map((name) => {
              const counts = new Map<string, number>();
              for (const r of rows)
                if (name in r.config) {
                  const v = String(r.config[name]);
                  counts.set(v, (counts.get(v) ?? 0) + 1);
                }
              return (
                <tr key={name}>
                  <td>{name}</td>
                  <td className="wrap">
                    {[...counts]
                      .sort(([a], [b]) =>
                        a.localeCompare(b, "en", { numeric: true }),
                      )
                      .map(([v, n]) => v + ": " + n)
                      .join(", ")}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </>
  );
}

function Pipeline({ data, result, select }: Shared) {
  const staged = data.results.filter((r) => r.stages);
  if (!staged.length) return <p>The file holds no stage timings.</p>;
  const current = result.stages ? result : staged[0];
  const baseline = staged[0];
  const rows = (r: Result) => Object.entries(r.stages!);
  const total = (r: Result) => rows(r).reduce((a, [, v]) => a + v, 0);
  return (
    <>
      <div className="controls">
        <label>
          Trial
          <select value={current.id} onChange={(e) => select(e.target.value)}>
            {staged.map((r) => (
              <option key={r.id}>{r.id}</option>
            ))}
          </select>
        </label>
      </div>
      <p>
        Wall time per event attributed to each stage; the stages add up to the
        inverse of throughput. {current.id}: {num(total(current))} ns (
        {describe(current.config)}). {baseline.id}: {num(total(baseline))} ns.
      </p>
      <Bars
        rows={rows(current).map(([name, v]) => ({
          label: name,
          value: v,
          text:
            num(v) +
            " ns, " +
            num((100 * v) / total(current)) +
            " % (" +
            baseline.id +
            ": " +
            num(baseline.stages![name] ?? NaN) +
            " ns)",
        }))}
      />
      <p>
        Attribution is exact only in this model. In a real pipeline overlapping
        stages make per-stage times add to more than the elapsed time.
      </p>
    </>
  );
}

function Inspector({ data, workload, result, select }: Shared) {
  const baseline = data.results.find((r) => r.status === "ok");
  const key = configKey(result.config);
  return (
    <>
      <div className="controls">
        <label>
          Trial
          <select value={result.id} onChange={(e) => select(e.target.value)}>
            {data.results.map((r) => (
              <option key={r.id} value={r.id}>
                {r.id} ({r.status})
              </option>
            ))}
          </select>
        </label>
      </div>
      <p data-testid="trial-status" className={"status-" + result.status}>
        {result.status === "ok"
          ? "Correctness passed; eligible for ranking."
          : "Status " + result.status + ", never ranked. " + result.reason}
      </p>
      <dl className="record">
        <dt>Workload</dt>
        <dd>
          {data.workload}
          {workload &&
            ` (${workload.instruments} instruments, depth ${workload.depth}, ${workload.states} states, ${num(workload.events)} events)`}
        </dd>
        <dt>Hardware</dt>
        <dd>{data.hardware}</dd>
        <dt>Configuration</dt>
        <dd>
          <code>{describe(result.config)}</code>
        </dd>
        {workload && (
          <>
            <dt>Key</dt>
            <dd>
              <code>{key}</code>
            </dd>
            <dt>Measurement</dt>
            <dd>None. Values are computed by the synthetic model.</dd>
          </>
        )}
      </dl>
      {result.metrics && baseline?.metrics && (
        <div className="scroll" tabIndex={0}>
          <table>
            <thead>
              <tr>
                <th>Metric</th>
                <th>This trial</th>
                <th>Baseline {baseline.id}</th>
                <th>Change</th>
              </tr>
            </thead>
            <tbody>
              {objectiveKeys.map((k) => {
                const change = result.metrics![k] / baseline.metrics![k] - 1;
                const better =
                  change !== 0 && change > 0 === (objectives[k].goal === "max");
                return (
                  <tr key={k}>
                    <td>{objectives[k].label}</td>
                    <td>{show(result.metrics![k], k)}</td>
                    <td>{show(baseline.metrics![k], k)}</td>
                    <td>
                      {change === 0
                        ? "same"
                        : (change > 0 ? "+" : "") +
                          num(change * 100) +
                          " %, " +
                          (better ? "better" : "worse")}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

function Regressions({ workload, result }: Shared) {
  const [key, setKey] = useState<Objective>("throughput");
  const [hybrid, setHybrid] = useState(true);
  if (!workload)
    return <p>An imported file describes one version; it has no history.</p>;
  const config = hybrid
    ? normalize({
        orderbook: "hybrid",
        layout: "soa",
        scheduler: "rayon",
        backend: "simd",
        workers: 8,
        batch: 4096,
      })
    : result.status === "ok"
      ? result.config
      : baselineConfig;
  const rows = history(config, workload, key);
  const scale = objectives[key].scale;
  const flags = rows.map((r, i) => {
    if (!i) return "";
    const change = r.median / rows[i - 1].median - 1;
    const worse = change > 0 !== (objectives[key].goal === "max");
    if (Math.abs(change) <= 0.05) return "";
    return (worse ? "Regression " : "Improvement ") + num(change * 100) + " %";
  });
  return (
    <>
      <div className="controls">
        <ObjectiveSelect label="Metric" value={key} onChange={setKey} />
        <label>
          Configuration
          <select
            value={hybrid ? "demo" : "selected"}
            onChange={(e) => setHybrid(e.target.value === "demo")}
          >
            <option value="demo">Hybrid book, SoA, Rayon, SIMD</option>
            <option value="selected">Selected trial</option>
          </select>
        </label>
      </div>
      <p>
        Hypothetical versions, five invented repetitions each. The line is the
        median, the bar spans lowest to highest. A step above 5 % is flagged;
        the threshold is illustrative.
      </p>
      <Lines
        title={objectives[key].label + " across hypothetical versions"}
        categories={rows.map((r) => r.version)}
        series={[
          {
            name: "median",
            values: rows.map((r) => r.median * scale),
            band: rows.map((r) => [r.low * scale, r.high * scale]),
          },
        ]}
        xLabel="Version"
        yLabel={objectives[key].unit}
      />
      <ul data-testid="flags">
        {rows.map(
          (r, i) =>
            flags[i] && (
              <li key={r.version}>
                {r.version}: {flags[i]}
                {r.notes.length ? " (" + r.notes.join("; ") + ")" : ""}
              </li>
            ),
        )}
        {!flags.some(Boolean) && (
          <li>
            No step above the threshold for this configuration. The invented
            changes affect: {changes.map((c) => c.value).join(", ")}.
          </li>
        )}
      </ul>
    </>
  );
}

const panels: Record<View, (p: Shared) => React.ReactNode> = {
  Overview: (p) => <Overview {...p} />,
  Components: (p) => <Components {...p} />,
  Sensitivity: (p) => <Sensitivity {...p} />,
  History: (p) => <History {...p} />,
  Pareto: (p) => (
    <ParetoView
      results={p.data.results}
      selected={p.result.id}
      onSelect={(id) => p.select(id)}
      imported={!p.workload}
    />
  ),
  Pipeline: (p) => <Pipeline {...p} />,
  Inspector: (p) => <Inspector {...p} />,
  Regressions: (p) => <Regressions {...p} />,
};

export function BenchmarkExplorer() {
  const [view, setView] = useState<View>("Overview");
  const [workloadId, setWorkload] = useState(workloads[0].id);
  const [imported, setImported] = useState<{ data: Dataset; n: number }>();
  const [error, setError] = useState("");
  const [selected, setSelected] = useState<string>();
  const tabs = useRef<HTMLDivElement>(null);
  const workload = imported
    ? undefined
    : workloads.find((w) => w.id === workloadId)!;
  const data = useMemo(
    () => imported?.data ?? study(workloads.find((w) => w.id === workloadId)!),
    [imported, workloadId],
  );
  const result =
    data.results.find((r) => r.id === selected) ??
    best(eligible(data.results), "throughput") ??
    data.results[0];
  const shared: Shared = {
    data,
    workload,
    result,
    select: (id, next) => {
      setSelected(id);
      if (next) setView(next);
    },
  };

  const reset = (next?: { data: Dataset; n: number }) => {
    setImported(next);
    setSelected(undefined);
    setError("");
  };
  const load = async (file: File | undefined) => {
    if (!file) return;
    try {
      // Refuse before reading: the parser checks the size again.
      if (file.size > limits.bytes)
        throw Error("The file exceeds the 1 MB limit");
      reset({
        data: parseImport(await file.text()),
        n: (imported?.n ?? 0) + 1,
      });
    } catch (e) {
      setError((e as Error).message);
    }
  };
  const download = () => {
    const url = URL.createObjectURL(
      new Blob([exportDataset(data)], { type: "application/json" }),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = "spectra-benchmark-illustrative.json";
    a.click();
    URL.revokeObjectURL(url);
  };
  const move = (e: KeyboardEvent) => {
    const step =
      e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : undefined;
    if (step === undefined) return;
    e.preventDefault();
    const i = (views.indexOf(view) + step + views.length) % views.length;
    setView(views[i]);
    tabs.current?.querySelectorAll("button")[i].focus();
  };

  return (
    <figure
      className="demo bench-opt not-prose"
      aria-label="Benchmark explorer"
    >
      <figcaption>
        <strong>Benchmark explorer</strong>
        <Badge imported={!!imported} />
      </figcaption>
      <div className="body">
        <div className="controls">
          {!imported && (
            <label>
              Workload
              <select
                value={workloadId}
                onChange={(e) => {
                  setWorkload(e.target.value);
                  setSelected(undefined);
                }}
              >
                {workloads.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.label}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label>
            Import a result file (stays in this browser)
            <input
              type="file"
              accept="application/json,.json"
              onChange={(e) => {
                void load(e.target.files?.[0]);
                e.target.value = "";
              }}
            />
          </label>
          <button type="button" onClick={download}>
            Download as JSON
          </button>
          {imported && (
            <button type="button" onClick={() => reset()}>
              Return to illustrative data
            </button>
          )}
        </div>
        {error && (
          <p role="alert" className="status-failed">
            Import rejected: {error}. The data shown is unchanged.
          </p>
        )}
        {imported && (
          <p>
            Showing “{data.title}”. The page checked the structure of the file,
            not the truth of its measurements.
          </p>
        )}
        <div className="tabs" role="tablist" ref={tabs} onKeyDown={move}>
          {views.map((v) => (
            <button
              key={v}
              type="button"
              role="tab"
              id={"bench-tab-" + v}
              aria-selected={v === view}
              aria-controls="bench-panel"
              tabIndex={v === view ? 0 : -1}
              onClick={() => setView(v)}
            >
              {v}
            </button>
          ))}
        </div>
        <div
          className="bench-view"
          role="tabpanel"
          id="bench-panel"
          aria-labelledby={"bench-tab-" + view}
          key={imported ? "import-" + imported.n : workloadId}
        >
          <p className="view-head">
            <strong>{view}</strong> <Badge imported={!!imported} />
          </p>
          {panels[view](shared)}
        </div>
      </div>
    </figure>
  );
}
