// Page blocks generated from the rule code, so that parameters and worked
// values are the ones the demonstration runs.
import { rule, runExample, type MvEvent } from "@/lib/multi-venue";

const number = (v: number | null | undefined) =>
  v === null || v === undefined
    ? "—"
    : Number(v.toFixed(4)).toLocaleString("en-US");

export function describeEvent(e: MvEvent) {
  if (e.kind === "trade")
    return `${e.venue} ${e.side === 1 ? "buy" : "sell"} ${e.qty} @ ${e.price}`;
  if (e.kind === "quote")
    return `${e.venue} quote ${e.bid} / ${e.ask}, depth ${e.bidQty} / ${e.askQty}`;
  return e.kind === "gap" ? `${e.venue} feed gap` : "timer";
}

export function VenueBarParams({ id }: { id: string }) {
  return (
    <div className="table-scroll" tabIndex={0}>
      <table>
        <thead>
          <tr>
            <th>Parameter</th>
            <th>Meaning</th>
            <th>Unit</th>
            <th>Demonstration domain</th>
            <th>Default</th>
          </tr>
        </thead>
        <tbody>
          {rule(id).params.map((p) => (
            <tr key={p.key}>
              <td>
                <code>{p.key}</code> · {p.label}
              </td>
              <td>{p.meaning}</td>
              <td>{p.unit}</td>
              <td>
                {number(p.min)} to {number(p.max)}
              </td>
              <td>{number(p.default)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function VenueBarExample({ id }: { id: string }) {
  const r = rule(id);
  const { events, params } = r.example;
  const { steps, bars } = runExample(r);
  return (
    <>
      <p>
        Parameters:{" "}
        {Object.entries(params).map(([k, v]) => (
          <code key={k} className="example-param">
            {k} = {v}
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
              <th>{r.statistic}</th>
              <th>Intermediate values</th>
              <th>Closes</th>
            </tr>
          </thead>
          <tbody>
            {events.map((e, i) => {
              const bar = bars.find((b) => b.triggerSeq === i);
              return (
                <tr key={i} data-closes={Boolean(bar)}>
                  <td>{i}</td>
                  <td>{e.t}</td>
                  <td>{describeEvent(e)}</td>
                  <td>{number(steps[i].value)}</td>
                  <td>
                    {Object.entries(steps[i].detail ?? {})
                      .map(
                        ([k, v]) =>
                          `${k} ${typeof v === "number" ? number(v) : v}`,
                      )
                      .join(" · ")}
                  </td>
                  <td>{bar ? `bar ${bar.id}: ${bar.reason}` : ""}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </>
  );
}
