// Engineering pages. Server side: the generated inventory is read here and only
// the parts a view needs are sent to the browser.
import type { MDXComponents } from "mdx/types";
import inventory from "@/data/inventory.json";
import { progress, type Inventory } from "@/lib/inventory";
import { Table } from "./engineering/inventory";
import { Dependencies } from "./engineering/dependencies";

const data = inventory as unknown as Inventory;
const m = data.metrics;

function Source() {
  return (
    <p className="inv-source not-prose">
      Generated from the component definitions at commit{" "}
      <code>{data.revision?.slice(0, 12) ?? "unknown"}</code>
      {data.date && ` (${data.date})`}. It describes the code, not who has read
      it.
    </p>
  );
}

function Tiles({ rows }: { rows: [string, number, string?][] }) {
  return (
    <dl className="inv-tiles">
      {rows.map(([label, value, note]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{value}</dd>
          {note && <dd className="inv-note">{note}</dd>}
        </div>
      ))}
    </dl>
  );
}

function InventoryMetrics() {
  return (
    <div className="inv not-prose">
      <Source />
      <h3>Components</h3>
      <Tiles
        rows={[
          ["Registered", m.registered],
          ["Implemented", m.implemented],
          ["Partially implemented", m.partial],
          ["Prototypes", m.prototype],
          ["Planned", m.planned],
          ["Unclassified files", m.unclassified],
        ]}
      />
      <h3>Checks and documentation of built components</h3>
      <Tiles
        rows={[
          ["Checks run in CI", m.checkedInCi, "Site and tooling"],
          ["Tests not run in CI", m.testsNotInCi],
          ["No tests listed", m.withoutTests],
          ["With documentation", m.documented],
        ]}
      />
    </div>
  );
}

function ComponentInventory() {
  return (
    <>
      <Source />
      <Table components={data.components} />
    </>
  );
}

function DependencyView() {
  return <Dependencies components={data.components} />;
}

function ImplementationProgress() {
  return (
    <div className="inv not-prose">
      <div
        className="inv-scroll"
        tabIndex={0}
        role="region"
        aria-label="Implementation by area, scrollable"
      >
        <table className="inv-plain">
          <thead>
            <tr>
              <th scope="col">Area</th>
              <th scope="col">Implemented</th>
              <th scope="col">Partial</th>
              <th scope="col">Prototype</th>
              <th scope="col">Planned</th>
              <th scope="col">Implemented share</th>
            </tr>
          </thead>
          <tbody>
            {progress(data.components).map(([name, row]) => {
              const total =
                row.implemented + row.partial + row.prototype + row.planned;
              return (
                <tr key={name}>
                  <th scope="row">{name}</th>
                  <td>{row.implemented}</td>
                  <td>{row.partial}</td>
                  <td>{row.prototype}</td>
                  <td>{row.planned}</td>
                  <td>
                    <meter
                      min={0}
                      max={total}
                      value={row.implemented}
                      aria-label={`${name}: ${row.implemented} of ${total} implemented`}
                    />{" "}
                    {row.implemented} of {total}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export const engineering: MDXComponents = {
  InventoryMetrics,
  ComponentInventory,
  DependencyView,
  ImplementationProgress,
};
