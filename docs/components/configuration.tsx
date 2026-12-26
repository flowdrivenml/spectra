// Parameter tables generated from the proposed configuration schema, so that
// the pages and the validator cannot describe a parameter differently.
import schema from "@/data/configuration/schema.json";
import { fields, rules, type Condition, type Field } from "@/lib/configuration";

const show = (v: unknown) => JSON.stringify(v);

function condition(c: Condition): string {
  if ("any" in c) return c.any.map(condition).join(" or ");
  return c.in
    ? `${c.field} is ${c.in.map(show).join(" or ")}`
    : `${c.field} is set${c.anywhere ? " in any table" : ""}`;
}

function domain(f: Field) {
  const parts = [f.type, f.unit];
  if (f.values) parts.push(f.values.map(show).join(", "));
  if (f.min !== undefined) parts.push(`min ${f.min}`);
  if (f.max !== undefined) parts.push(`max ${f.max}`);
  if (f.exclusive_min !== undefined)
    parts.push(`greater than ${f.exclusive_min}`);
  return parts.filter(Boolean).join(" · ");
}

function ConfigFields({ sections }: { sections: string }) {
  const wanted = sections.split(",");
  const rows = fields.filter((f) => wanted.includes(f.id.split(".")[0]));
  if (!rows.length) throw Error("No configuration fields in " + sections);
  return (
    <div className="table-scroll" tabIndex={0}>
      <table>
        <thead>
          <tr>
            <th>Field</th>
            <th>Type and range</th>
            <th>Default</th>
            <th>Applies</th>
            <th>Change</th>
            <th>Meaning and effect</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((f) => (
            <tr key={f.id}>
              <td>
                <code>{f.id}</code>
                <br />
                {f.label}
              </td>
              <td>{domain(f)}</td>
              <td>
                {f.default !== undefined ? (
                  <code>{show(f.default)}</code>
                ) : f.required ? (
                  "required"
                ) : (
                  "none"
                )}
              </td>
              <td>
                {f.available_when?.map(condition).join("; and ") ?? "always"}
              </td>
              <td>
                {f.change}
                {f.optimizable && " · optimizable"}
              </td>
              <td>
                {f.description} {f.effect}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function ConfigRules() {
  return (
    <div className="table-scroll" tabIndex={0}>
      <table>
        <thead>
          <tr>
            <th>Rule</th>
            <th>When</th>
            <th>Then required</th>
          </tr>
        </thead>
        <tbody>
          {rules.map((r) => (
            <tr key={r.id}>
              <td>
                <code>{r.id}</code>
                <br />
                {r.message}
              </td>
              <td>{r.when.map(condition).join("; and ")}</td>
              <td>{r.require.map(condition).join("; and ")}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function ChangeClasses() {
  const yes = (v: boolean) => (v ? "yes" : "no");
  return (
    <div className="table-scroll" tabIndex={0}>
      <table>
        <thead>
          <tr>
            <th>Class</th>
            <th>Meaning</th>
            <th>Restart</th>
            <th>Build</th>
            <th>State and checkpoints reusable</th>
          </tr>
        </thead>
        <tbody>
          {Object.entries(schema.change_classes).map(([id, c]) => (
            <tr key={id}>
              <td>
                <code>{id}</code>
              </td>
              <td>{c.label}</td>
              <td>{yes(c.restart)}</td>
              <td>{yes(c.compile)}</td>
              <td>{yes(c.keeps_state)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export const configuration = { ConfigFields, ConfigRules, ChangeClasses };
