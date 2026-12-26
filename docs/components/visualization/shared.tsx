"use client";
import { useState, type ReactNode } from "react";
import {
  LOW,
  type Episode,
  type Frame,
  type VizEvent,
} from "@/lib/visualization";
import { sum } from "@/lib/visualization-measures";
import type { Amplitude, Scale } from "@/lib/visualization-theme";
import { fmt, Plot, type Bar } from "./primitives";

export type Options = {
  /** Price ticks per displayed row. */
  resolution: number;
  halfLife: number;
  /** Steps averaged into one displayed column. */
  binning: number;
  amplitude: Amplitude;
  scale: Scale;
};
export type ViewProps = {
  events: VizEvent[];
  /** Replayed only up to the cursor. */
  frames: Frame[];
  episodes: Episode[];
  t: number;
  o: Options;
};

export function Select<T extends string | number>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: [T, string][];
  onChange: (v: T) => void;
}) {
  return (
    <label>
      {label}
      <select
        value={value}
        onChange={(e) => {
          const found = options.find(([k]) => String(k) === e.target.value);
          if (found) onChange(found[0]);
        }}
      >
        {options.map(([key, name]) => (
          <option key={key} value={key}>
            {name}
          </option>
        ))}
      </select>
    </label>
  );
}

export function useChoice<T extends string | number>(
  label: string,
  initial: T,
  options: [T, string][],
) {
  const [value, set] = useState(initial);
  return [
    value,
    <Select
      key={label}
      label={label}
      value={value}
      options={options}
      onChange={set}
    />,
  ] as const;
}

export const Controls = ({ children }: { children: ReactNode }) => (
  <div className="lab-controls">{children}</div>
);

/** The price rows ever covered so far, as [first, count] of price indices. */
export function priceRange(frames: Frame[], resolution = 1) {
  let lo = Infinity;
  let hi = -Infinity;
  for (const f of frames)
    f.depth.forEach((v, i) => {
      if (v === null) return;
      lo = Math.min(lo, i);
      hi = Math.max(hi, i);
    });
  if (hi < lo) return [0, 1] as const;
  const from = Math.floor(lo / resolution) * resolution;
  return [from, hi - from + 1] as const;
}
export const priceOf = (from: number, row: number, resolution = 1) =>
  resolution === 1
    ? String(LOW + from + row)
    : `${LOW + from + row * resolution} to ${LOW + from + (row + 1) * resolution - 1}`;

/** The book and executions behind one selected step. */
export function Snapshot({
  frames,
  step,
  title,
}: {
  frames: Frame[];
  step: number;
  title: string;
}) {
  const f = frames[step];
  if (!f) return null;
  const bars: Bar[] = f.depth.flatMap((v, i) =>
    v === null
      ? []
      : [
          {
            x0: 0,
            x1: f.side[i] === "bid" ? -v : v,
            y0: LOW + i - 0.4,
            y1: LOW + i + 0.4,
            tone: f.side[i] === "bid" ? ("buy" as const) : ("sell" as const),
            text: `${f.side[i]} ${v} at ${LOW + i}`,
          },
        ],
  );
  return (
    <figure className="viz-snapshot">
      <figcaption>
        {title}: second {step}
      </figcaption>
      <p>
        {f.valid
          ? `Mid ${fmt(f.mid)}. Bought ${sum(f.buy)}, sold ${sum(f.sell)}, withdrawn ${sum(f.withdrawn)}, ${f.updates} book updates.`
          : "Feed interrupted: the book is unknown."}
      </p>
      {bars.length > 0 && (
        <Plot
          label={`Displayed depth at second ${step}`}
          x="size (bids left, offers right)"
          y="price"
          bars={bars}
          height={200}
        />
      )}
    </figure>
  );
}
