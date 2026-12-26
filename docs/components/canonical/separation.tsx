"use client";
import { useState } from "react";
import {
  SpectraDiagram,
  type DiagramEdge,
  type DiagramNode,
} from "../diagrams/spectra";

const physical = {
  decimal: {
    label: "Decimal record",
    price: "Decimal 100.25",
    quantity: "Decimal 0.003",
    context: "None needed to read the value; units still required.",
  },
  fixed: {
    label: "Fixed-point record",
    price: "i64 10025, scale 2",
    quantity: "i64 3, scale 3",
    context: "Scale of each field, bound once per batch or stream.",
  },
  ticks: {
    label: "Tick and lot record",
    price: "i64 tick 2005, tick size 0.05",
    quantity: "i64 3 lots, lot size 0.001",
    context: "Instrument quanta and specification revision.",
  },
  columns: {
    label: "Columnar batch",
    price: "i64 column [2005, …], one tick size",
    quantity: "i64 column [3, …], one lot size",
    context: "Schema metadata for the whole batch.",
  },
  borrowed: {
    label: "Borrowed view",
    price: 'token "100.25" in the message buffer',
    quantity: 'token "0.003" in the message buffer',
    context: "Valid only while the buffer is; decoded on read.",
  },
} as const;
type Kind = keyof typeof physical;

const nodes: Record<string, DiagramNode> = {
  contract: {
    label: "Semantic trade",
    tag: "Meaning",
    summary:
      "Price in quote per base, quantity in a stated unit, aggressor side, event time, identity, validity.",
  },
  ...Object.fromEntries(
    Object.entries(physical).map(([key, p]) => [
      key,
      { label: p.label, tag: "Physical" },
    ]),
  ),
  feature: {
    label: "Signed volume",
    tag: "Operator",
    summary: "Needs quantity, its unit and the aggressor side only.",
  },
};
const edges: DiagramEdge[] = Object.keys(physical).flatMap(
  (key): DiagramEdge[] => [
    ["contract", key],
    [key, "feature"],
  ],
);

export function SemanticPhysical() {
  const [kind, setKind] = useState<Kind>("ticks");
  const p = physical[kind];
  return (
    <div className="canon not-prose">
      <SpectraDiagram
        title="One meaning, several representations"
        caption="Proposed. Select a representation: the contract above does not change."
        nodes={nodes}
        edges={edges}
        selected={kind}
        onSelect={(id) => {
          if (id in physical) setKind(id as Kind);
        }}
      />
      <figure className="demo" aria-label="Encoding of one trade">
        <figcaption>
          <strong>A buy of 0.003 base units at 100.25</strong>
          <span className="illustrative">Worked example</span>
        </figcaption>
        <div className="body">
          <div className="controls">
            {(Object.keys(physical) as Kind[]).map((key) => (
              <button
                key={key}
                type="button"
                aria-pressed={kind === key}
                onClick={() => setKind(key)}
              >
                {physical[key].label}
              </button>
            ))}
          </div>
          <div className="scroll" aria-live="polite">
            <table>
              <thead>
                <tr>
                  <th>Contract field</th>
                  <th>Meaning (fixed)</th>
                  <th>{p.label}</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>price</td>
                  <td>100.25 quote per base</td>
                  <td data-testid="physical-price">{p.price}</td>
                </tr>
                <tr>
                  <td>quantity</td>
                  <td>0.003 base</td>
                  <td>{p.quantity}</td>
                </tr>
                <tr>
                  <td>notional</td>
                  <td>0.30075 quote</td>
                  <td>derived exactly</td>
                </tr>
              </tbody>
            </table>
          </div>
          <p className="takeaway">Needs: {p.context}</p>
        </div>
      </figure>
    </div>
  );
}
