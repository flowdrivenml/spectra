import type { ReactNode } from "react";

const kinds = {
  definition: "Definition",
  assumption: "Assumption",
  derivation: "Derivation",
  complexity: "Computational complexity",
  constraint: "Implementation constraint",
};

/** A numbered-paper style block. `kind` changes the label and the rule colour. */
export function Definition({
  title,
  kind = "definition",
  children,
}: {
  title: string;
  kind?: keyof typeof kinds;
  children: ReactNode;
}) {
  if (!Object.hasOwn(kinds, kind)) throw Error("Unknown block " + kind);
  return (
    <div className="definition" data-kind-block={kind}>
      <strong>
        {kinds[kind]} · {title}
      </strong>
      {children}
    </div>
  );
}
