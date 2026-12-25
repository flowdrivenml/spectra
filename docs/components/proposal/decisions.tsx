import { headingId } from "@/lib/heading-id";
import { read } from "@/lib/source";

type State = "open" | "leaning" | "proposed" | "accepted" | "rejected";
const states: Record<State, [string, string]> = {
  open: ["Open", "amber"],
  leaning: ["Open · recommendation", "lavender"],
  proposed: ["Proposed", "lavender"],
  accepted: ["Accepted", "green"],
  rejected: ["Rejected", "blue"],
};

function Badge({ state }: { state: State }) {
  if (!Object.hasOwn(states, state)) throw Error("Unknown decision " + state);
  return (
    <span className="status" data-tone={states[state][1]}>
      {states[state][0]}
    </span>
  );
}

/** Place directly under a `## D000 — Title` or `## G000 — Title` heading. */
export function DecisionMeta({
  status,
  discussion,
}: {
  status: State;
  area: string;
  discussion?: string;
}) {
  return (
    <p className="decision-meta">
      <Badge state={status} />
      {discussion ? (
        <a href={discussion}>Discussion</a>
      ) : (
        <span>No discussion thread yet</span>
      )}
    </p>
  );
}

/** Summary table generated from the headings of the register page itself. */
export function DecisionRegister({
  file = "decisions/index.mdx",
}: {
  file?: string;
}) {
  const { body } = read(file);
  const rows = [
    ...body.matchAll(
      /^## (([DG]\d{3}) — (.+))\n\s*<DecisionMeta status="(\w+)" area="([^"]+)"/gm,
    ),
  ];
  const headings = body.match(/^## [DG]\d{3} /gm)?.length ?? 0;
  if (rows.length !== headings)
    throw Error("Every decision needs <DecisionMeta status area> under it");
  const used = new Set<string>();
  return (
    <div className="table-scroll">
      <table>
        <thead>
          <tr>
            <th>ID</th>
            <th>Decision</th>
            <th>Area</th>
            <th>Status</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(([, heading, id, title, state, area]) => (
            <tr key={id}>
              <td>{id}</td>
              <td>
                <a href={"#" + headingId(heading, used)}>{title}</a>
              </td>
              <td>{area}</td>
              <td>
                <Badge state={state as State} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
