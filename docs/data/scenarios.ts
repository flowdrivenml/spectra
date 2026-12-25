// Paths through preparation, for the pipeline scenario explorer.
import { revisions } from "./components";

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
    existing: "FinThesis downloads, discovery and registry.",
    proposed: "None. Stays in FinThesis.",
    maturity: "Implemented in FinThesis",
  },
  {
    id: "normalize",
    name: "Normalization",
    purpose: "Interpret source records as canonical trades and depth.",
    inputs: "Raw copies, a format profile, instrument specifications",
    outputs: "Canonical Parquet by logical stream",
    existing: "lab/normalize with shared formats and io.",
    proposed: "Own parsing and normalization behind a library boundary.",
    maturity: "Implemented; extraction proposed",
    path: "engine/src/lab/normalize",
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
    path: "engine/src/shared/historical/integrity.rs",
  },
  {
    id: "merge",
    name: "Merge (optional)",
    purpose: "Place several streams on one deterministic timeline.",
    inputs: "Normalized files",
    outputs: "Chronological or causal merged Parquet",
    existing: "lab/merge and the merge-core crate.",
    proposed: "Reuse the core; adapt execution.",
    maturity: "Implemented; extraction proposed",
    path: "engine/src/shared/merge",
  },
  {
    id: "convert",
    name: "Conversion (optional)",
    purpose: "Value events in a common quote currency.",
    inputs: "A merged timeline and reference trades",
    outputs: "Original fields plus target-quote values and evidence",
    existing: "lab/convert and shared/conversion.",
    proposed: "Offer as an optional operator.",
    maturity: "Implemented; extraction proposed",
    path: "engine/src/lab/convert",
  },
  {
    id: "state",
    name: "State reconstruction",
    purpose: "Rebuild the observed book from snapshots and updates.",
    inputs: "Ordered depth events",
    outputs: "Book state with validity",
    existing: "Segment and sequence tracking during ingestion; L2 book stores.",
    proposed: "A replayable state layer features can read.",
    maturity: "Parts implemented; layer proposed",
    path: "engine/src/research/books",
  },
  {
    id: "sample",
    name: "Sampling",
    purpose: "Decide where one observation ends.",
    inputs: "Ordered events and state",
    outputs: "Sample boundaries with availability times",
    existing: "Fixed-threshold prototype.",
    proposed: "General sampling engine.",
    maturity: "Prototype",
    path: "engine/src/research/spectra/src/lib.rs",
  },
  {
    id: "features",
    name: "Features",
    purpose: "Compute structural and statistical values.",
    inputs: "Events, state, sample boundaries",
    outputs: "Feature values with validity",
    existing: "Small prototype: footprint, ladder, intensity.",
    proposed: "Operators in a shared computational graph.",
    maturity: "Prototype",
    path: "engine/src/research/spectra",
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
    note: "Your own canonical data can bypass FinThesis entirely. Validation still runs.",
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
  `https://github.com/${revisions.finthesis.repo}/${/\.[a-z]+$/.test(path) ? "blob" : "tree"}/${revisions.finthesis.commit}/${path}`;
