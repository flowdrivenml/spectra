import katex from "katex";
import Link from "next/link";
import { demos } from "@/lib/features/demos";
import { read } from "@/lib/source";
import { CatalogueLoader } from "./catalogue-loader";
import { DemoLoader } from "./demo";
import { entries, featurePages } from "./pages";

export function FeatureDemo({ id }: { id: string }) {
  if (!demos.some((d) => d.id === id))
    throw Error("Unknown feature demonstration " + id);
  return <DemoLoader id={id} />;
}

export function FamilyIndex({ family }: { family: string }) {
  const rows = featurePages
    .filter(
      (p) =>
        p.id.startsWith(family + "/") && p.file.split("/")[2] !== "index.mdx",
    )
    .sort((a, b) => a.label.localeCompare(b.label));
  if (!rows.length) return <p>No pages in this family yet.</p>;
  const metas = rows.map((p) => read(p.file).meta);
  // Columns that no page in the family declares are left out.
  const columns = (
    [
      ["inputs", "Inputs"],
      ["output", "Output"],
      ["incremental", "Incremental"],
      ["provenance", "Provenance"],
    ] as const
  ).filter(([key]) => metas.some((meta) => meta[key]));
  return (
    <div className="table-scroll" tabIndex={0}>
      <table>
        <thead>
          <tr>
            <th>Page</th>
            <th>Description</th>
            {columns.map(([key, name]) => (
              <th key={key}>{name}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((p, i) => (
            <tr key={p.id}>
              <td>
                <Link href={p.url + "/"} prefetch={false}>
                  {p.title}
                </Link>
              </td>
              <td>{p.description}</td>
              {columns.map(([key]) => (
                <td key={key}>{metas[i][key] || "—"}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function FeatureCatalogue() {
  const all = entries();
  // MathML is a fraction of the size of KaTeX's HTML output.
  const shown = all.map((e) => ({
    ...e,
    preview: e.preview
      ? katex.renderToString(e.preview, {
          output: "mathml",
          throwOnError: false,
        })
      : "",
  }));
  return (
    <CatalogueLoader
      entries={shown}
      pages={Object.fromEntries(featurePages.map((p) => [p.id, p.title]))}
    />
  );
}
