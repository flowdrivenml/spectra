import { isStatus, statuses, type Status } from "@/lib/status";

export function StatusBadge({ value }: { value: Status }) {
  if (!isStatus(value)) throw Error("Unknown status " + value);
  const [label, tone, meaning] = statuses[value];
  return (
    <span className="status" data-tone={tone} title={meaning}>
      {label}
    </span>
  );
}

/** `where` names the repository a capability exists in, e.g. FinThesis. */
export function Status({ value, where }: { value: Status; where?: string }) {
  return (
    <span className="status-where">
      <StatusBadge value={value} />
      {where && <> in {where}</>}
    </span>
  );
}

export function StatusLegend() {
  return (
    <div className="table-scroll">
      <table>
        <thead>
          <tr>
            <th>Status</th>
            <th>Meaning</th>
          </tr>
        </thead>
        <tbody>
          {(Object.keys(statuses) as Status[]).map((key) => (
            <tr key={key}>
              <td>
                <StatusBadge value={key} />
              </td>
              <td>{statuses[key][2]}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
