// Paths through preparation, for the pipeline scenario explorer.
import { repository } from "@/lib/site.mjs";

export type Stage = {
  id: string;
  name: string;
  purpose: string;
  inputs: string;
  outputs: string;
  existing: string;
  proposed: string;
  maturity: string;
  path?: string;
};

export const stages: Stage[] = [
  {
    id: "acquire",
    name: "Acquisition",
    purpose: "Obtain or register recordings.",
    inputs: "Provider archives or your own files",
    outputs: "Registered raw copies",
    existing: "A script that fetches original exchange archives.",
    proposed: "Acquisition stays outside the engine.",
    maturity: "Utility script",
  },
  {
    id: "normalize",
    name: "Normalization",
    purpose: "Interpret source records as canonical trades and depth.",
    inputs: "Raw copies, a format profile, instrument specifications",
    outputs: "Canonical Parquet by logical stream",
    existing:
      "Exchange adapters, format profiles and canonical Parquet output.",
    proposed: "A narrower library boundary.",
    maturity: "Implemented",
    path: "src/normalize",
  },
  {
    id: "integrity",
    name: "Integrity",
    purpose: "Decide what was observed reliably.",
    inputs: "Records, sequences, policies",
    outputs: "Accepted, rejected or degraded with evidence",
    existing: "Integrity policies, sequence tracking, publication checks.",
    proposed: "Carry validity through to features.",
    maturity: "Implemented at ingestion; feature-level validity proposed",
    path: "src/runtime/integrity.rs",
  },
  {
    id: "merge",
    name: "Merge (optional)",
    purpose: "Place several streams on one deterministic timeline.",
    inputs: "Normalized files",
    outputs: "Chronological or causal merged Parquet",
    existing: "Deterministic k-way merge of normalized streams.",
    proposed: "Merging while computing.",
    maturity: "Implemented",
    path: "src/merge",
  },
  {
    id: "convert",
    name: "Conversion (optional)",
    purpose: "Value events in a common quote currency.",
    inputs: "A merged timeline and reference trades",
    outputs: "Original fields plus target-quote values and evidence",
    existing:
      "Valuation in a target quote currency from prior reference trades.",
    proposed: "Use as an optional operator.",
    maturity: "Implemented",
    path: "src/convert",
  },
  {
    id: "state",
    name: "State reconstruction",
    purpose: "Rebuild the observed book from snapshots and updates.",
    inputs: "Ordered depth events",
    outputs: "Book state with validity",
    existing: "Segment and sequence tracking during normalization.",
    proposed: "A replayable state layer features can read.",
    maturity: "Parts implemented; layer proposed",
    path: "src/domain/book",
  },
  {
    id: "sample",
    name: "Sampling",
    purpose: "Decide where one observation ends.",
    inputs: "Ordered events and state",
    outputs: "Sample boundaries with availability times",
    existing: "Nothing.",
    proposed: "General sampling engine.",
    maturity: "Proposed",
  },
  {
    id: "features",
    name: "Features",
    purpose: "Compute structural and statistical values.",
    inputs: "Events, state, sample boundaries",
    outputs: "Feature values with validity",
    existing: "Nothing.",
    proposed: "Operators in a shared computational graph.",
    maturity: "Proposed",
  },
  {
    id: "output",
    name: "Output",
    purpose: "Hand results to a consumer.",
    inputs: "Feature values",
    outputs: "Parquet, Arrow or a live stream",
    existing: "Parquet publication for preparation stages only.",
    proposed: "Feature datasets and intermediate storage.",
    maturity: "Proposed for features",
  },
];

export type Scenario = {
  name: string;
  start: string;
  run: string[];
  note: string;
};

export const scenarios: Scenario[] = [
  {
    name: "Raw trades that need normalization",
    start: "Compressed exchange archive",
    run: ["acquire", "normalize", "integrity", "sample", "features", "output"],
    note: "One stream needs no merge, no conversion and no book.",
  },
  {
    name: "Existing normalized trades",
    start: "Canonical trade Parquet",
    run: ["integrity", "sample", "features", "output"],
    note: "Canonical data enters directly. Validation still runs.",
  },
  {
    name: "Historical L2 needing reconstruction",
    start: "Recorded snapshots and updates",
    run: [
      "acquire",
      "normalize",
      "integrity",
      "state",
      "sample",
      "features",
      "output",
    ],
    note: "Depth alone does not require merging it with trades.",
  },
  {
    name: "Combined trades and depth",
    start: "Normalized trade and depth streams",
    run: ["integrity", "merge", "state", "sample", "features", "output"],
    note: "A merge is needed because the features read both. The tie-break order becomes part of the result.",
  },
  {
    name: "Several instruments, one exchange",
    start: "Normalized streams",
    run: ["integrity", "merge", "convert", "sample", "features", "output"],
    note: "Merge only if features compare instruments; convert only if their quote currencies differ and you need one unit.",
  },
  {
    name: "Several instruments across exchanges",
    start: "Normalized streams from several venues",
    run: [
      "integrity",
      "merge",
      "convert",
      "state",
      "sample",
      "features",
      "output",
    ],
    note: "Venue clocks are not synchronized. Ordering by timestamp is a convention, not a statement about what happened first.",
  },
];

export const stageUrl = (path: string) =>
  `${repository}/${/\.[a-z]+$/.test(path) ? "blob" : "tree"}/main/${path}`;
