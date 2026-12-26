// Engineering transparency pages. Server side: the generated snapshot is read
// here and only the parts a view needs are sent to the browser.
import type { MDXComponents } from "mdx/types";
import Link from "next/link";
import snapshot from "@/data/governance/snapshot.json";
import {
  history,
  maintainerName,
  progress,
  type Filters,
  type Snapshot,
} from "@/lib/transparency";
import { Inventory } from "./governance/inventory";
import { Dependencies, Matrix } from "./governance/views";

const data = snapshot as unknown as Snapshot;
const inventory = {
  components: data.components,
  maintainers: data.maintainers,
  dimensions: data.dimensions,
};
const m = data.metrics;

function Source() {
  return (
    <p className="gov-source not-prose">
      Generated snapshot of commit{" "}
      <code>{data.source.revision?.slice(0, 12) ?? "unknown"}</code>
      {data.generated_at && ` (${data.generated_at.slice(0, 10)})`}, policy{" "}
      {data.policy_version}, {data.mode} mode. It is a view of the registry and
      records, never review evidence. {data.authentication.note}
    </p>
  );
}

function Tiles({ rows }: { rows: [string, number | null, string?][] }) {
  return (
    <dl className="gov-tiles">
      {rows.map(([label, value, note]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{value ?? "Unavailable"}</dd>
          {note && <dd className="gov-note">{note}</dd>}
        </div>
      ))}
    </dl>
  );
}

function GovernanceMetrics() {
  const built = m.registered - m.planned;
  return (
    <div className="gov not-prose">
      <Source />
      <h3>Inventory</h3>
      <Tiles
        rows={[
          ["Registered components", m.registered],
          ["Planned", m.planned],
          ["Implemented", m.implemented],
          ["Partially implemented", m.partial],
          ["Prototypes", m.prototype],
          ["Unclassified files", m.unclassified],
        ]}
      />
      <h3>Verification, of {built} built components</h3>
      <Tiles
        rows={[
          ["Checks run in CI", m.automated_checks_in_ci, "Site and tooling"],
          ["Tests not run in CI", m.automated_tests_present],
          ["Recorded check results", m.automated_results_recorded],
          ...data.maintainers.map((p): [string, number] => [
            `Reviewed by ${maintainerName(p)}`,
            m.reviewed_by[p.id] ?? 0,
          ]),
          ["Reviewed by both", m.reviewed_by_all],
          ["Critical awaiting review", m.critical_awaiting_review],
          ["Awaiting review", m.awaiting_review],
          ["Stale reviews", m.stale],
          ["Exempt", m.exempt, "No manual review required"],
        ]}
      />
      <h3>Provenance of built components</h3>
      <Tiles
        rows={[
          ["AI-generated", m.ai_generated],
          ["Development method unknown", m.ai_method_unknown],
          ["Imported", m.imported],
          ["Unknown origin", m.unknown_provenance],
        ]}
      />
      <h3>Open warnings</h3>
      <ul>
        {data.warnings.map((w) => (
          <li key={w}>{w}</li>
        ))}
      </ul>
    </div>
  );
}

function ComponentInventory(preset: Filters) {
  return (
    <>
      <Source />
      <Inventory data={inventory} preset={{ ...preset }} />
    </>
  );
}

function ReviewMatrix() {
  return (
    <>
      <Source />
      <Matrix data={inventory} />
    </>
  );
}

function DependencyView() {
  return (
    <>
      <Source />
      <Dependencies data={inventory} />
    </>
  );
}

function ImplementationProgress() {
  return (
    <div className="gov not-prose">
      <Source />
      <div
        className="gov-scroll"
        tabIndex={0}
        role="region"
        aria-label="Implementation by area, scrollable"
      >
        <table className="gov-plain">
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

function VerificationHistory() {
  const rows = history(data.components);
  return (
    <div className="gov not-prose">
      <Source />
      {rows.length === 0 ? (
        <p data-testid="gov-no-history">
          <strong>No review records.</strong> No human technical review of any
          component has been recorded.
        </p>
      ) : (
        <ul>
          {rows.map((h) => (
            <li key={h.id}>
              {h.date.slice(0, 10)} <code>{h.component}</code> {h.reviewer}:{" "}
              {h.outcome} ({h.dimensions.join(", ")}) of{" "}
              {h.reviewed_revision.slice(0, 12)}
              {h.authenticated ? "" : `. Not counted: ${h.problem}`}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function ReleaseSummary() {
  const built = data.components.filter(
    (c) => !c.group && c.implementation !== "planned",
  );
  const levels = [
    "experimental",
    "development",
    "candidate",
    "verified",
    "stable",
  ];
  return (
    <div className="gov not-prose">
      <Source />
      <Tiles
        rows={[
          ...levels.map((l): [string, number] => [
            l[0].toUpperCase() + l.slice(1),
            built.filter((c) => c.release.maturity === l).length,
          ]),
          [
            "Eligible for a stable release",
            built.filter((c) => c.release.eligible_for_stable).length,
          ],
        ]}
      />
      <p>
        Blockers of each component are listed below and in its detail panel on
        the{" "}
        <Link href="/engineering/transparency/inventory/" prefetch={false}>
          inventory
        </Link>
        .
      </p>
      {["R0", "R1"].map((level) => (
        <details key={level}>
          <summary>
            {level} components and what blocks them (
            {built.filter((c) => c.criticality === level).length})
          </summary>
          <ul>
            {built
              .filter((c) => c.criticality === level)
              .map((c) => (
                <li key={c.id}>
                  <code>{c.id}</code>: {c.release.blockers.join("; ") || "none"}
                </li>
              ))}
          </ul>
        </details>
      ))}
    </div>
  );
}

export const governance: MDXComponents = {
  GovernanceMetrics,
  ComponentInventory,
  ReviewMatrix,
  DependencyView,
  ImplementationProgress,
  VerificationHistory,
  ReleaseSummary,
};
