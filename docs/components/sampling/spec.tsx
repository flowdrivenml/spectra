// Page blocks generated from the operator registry, so that the parameters and
// worked arithmetic on a page are the ones the demonstration actually runs.
import { operator, run, type MarketEvent } from "@/lib/sampling";

const number = (v: number | null | undefined) =>
  v === null || v === undefined ? "—" : String(Number(v.toFixed(4)));

export function Provenance({ op }: { op: string }) {
  const o = operator(op);
  return (
    <dl className="provenance not-prose">
      <div>
        <dt>Methodology origin</dt>
        <dd>{o.provenance}</dd>
      </div>
      <div>
        <dt>Implementation</dt>
        <dd>Website demonstration only · not in a Spectra engine</dd>
      </div>
      <div>
        <dt>Empirical validation</dt>
        <dd>None claimed</dd>
      </div>
    </dl>
  );
}

export function ParameterTable({ op }: { op: string }) {
  const o = operator(op);
  return (
    <div className="table-scroll" tabIndex={0}>
      <table>
        <thead>
          <tr>
            <th>Parameter</th>
            <th>Symbol</th>
            <th>Type and domain</th>
            <th>Unit</th>
            <th>Meaning</th>
            <th>Raising it</th>
          </tr>
        </thead>
        <tbody>
          {o.params.map((p) => (
            <tr key={p.key}>
              <td>
                <code>{p.key}</code>
                {p.optional && " (optional)"}
              </td>
              <td>{p.symbol}</td>
              <td>
                {p.type}, {p.min} to {p.max} in this demonstration
              </td>
              <td>{p.unit}</td>
              <td>{p.meaning}</td>
              <td>{p.raising}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function describe(e: MarketEvent) {
  const venue = "venue" in e && e.venue === "B" ? "B " : "";
  if (e.kind === "trade")
    return `${venue}${e.side === 1 ? "buy" : e.side === -1 ? "sell" : "unknown"} ${e.qty} @ ${e.price}`;
  if (e.kind === "book") {
    const side = (levels: [number, number][]) =>
      levels.map(([p, s]) => `${s}@${p}`).join(" ") || "empty";
    return `${venue}book · bid ${side(e.bids)} · ask ${side(e.asks)}`;
  }
  return e.kind === "gap" ? "feed gap" : "timer";
}

export function WorkedExample({ op }: { op: string }) {
  const o = operator(op);
  const { events, params } = o.example;
  const { steps, bars } = run(o, events, params);
  return (
    <>
      <p>
        Parameters:{" "}
        {o.params.map((p) => (
          <code key={p.key} className="example-param">
            {p.key} = {params[p.key]}
          </code>
        ))}
      </p>
      <div className="table-scroll" tabIndex={0}>
        <table className="worked">
          <thead>
            <tr>
              <th>#</th>
              <th>t (ms)</th>
              <th>Event</th>
              <th>Intermediate values</th>
              <th>{o.statistic}</th>
              <th>Threshold</th>
              <th>Closes</th>
            </tr>
          </thead>
          <tbody>
            {steps.map((s, i) => (
              <tr key={i} data-closes={Boolean(s.closed)}>
                <td>{i}</td>
                <td>{events[i].t}</td>
                <td>{describe(events[i])}</td>
                <td>
                  {Object.entries(s.detail ?? {})
                    .map(
                      ([k, v]) =>
                        `${k} ${typeof v === "number" ? number(v) : v}`,
                    )
                    .join(" · ")}
                </td>
                <td>{number(s.value)}</td>
                <td>{number(s.threshold)}</td>
                <td>{s.closed ? `bar ${s.closed.id}` : ""}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p>Resulting bars:</p>
      <div className="table-scroll" tabIndex={0}>
        <table>
          <thead>
            <tr>
              <th>Bar</th>
              <th>Events</th>
              <th>O / H / L / C</th>
              <th>Volume</th>
              <th>Notional</th>
              <th>Statistic</th>
              <th>Available at</th>
              <th>Reason</th>
            </tr>
          </thead>
          <tbody>
            {bars.map((b) => (
              <tr key={b.id}>
                <td>{b.id}</td>
                <td>
                  {b.firstSeq}–{b.lastSeq}
                </td>
                <td>
                  {[b.open, b.high, b.low, b.close].map(number).join(" / ")}
                </td>
                <td>{b.volume}</td>
                <td>{b.notional}</td>
                <td>{number(b.statistic)}</td>
                <td>{b.availableTime}</td>
                <td>{b.reason}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
