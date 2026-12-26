import { parse } from "@/lib/mermaid.mjs";
import { SpectraDiagram } from "./spectra";

/** Pages write diagrams as Mermaid text; they are drawn like every other one. */
export function Mermaid({
  definition,
  caption,
}: {
  definition: string;
  caption?: string;
}) {
  const { nodes, edges } = parse(definition);
  return (
    <SpectraDiagram
      title={
        caption ??
        (definition.startsWith("stateDiagram")
          ? "State transitions"
          : "Flow of the stages")
      }
      nodes={nodes}
      edges={edges}
    />
  );
}
