"use client";

export function Slider({
  label,
  value,
  show,
  min,
  max,
  step = 1,
  onChange,
}: {
  label: string;
  value: number;
  show: string;
  min: number;
  max: number;
  step?: number;
  onChange: (v: number) => void;
}) {
  return (
    <label>
      {label}: {show}
      <input
        type="range"
        aria-label={label}
        aria-valuetext={show}
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
      />
    </label>
  );
}

/** Three significant digits with a k, M or G suffix. */
export function short(x: number) {
  for (const [size, suffix] of [
    [1e9, "G"],
    [1e6, "M"],
    [1e3, "k"],
  ] as const)
    if (x >= size) return Number((x / size).toPrecision(3)) + suffix;
  return String(Number(x.toPrecision(3)));
}
