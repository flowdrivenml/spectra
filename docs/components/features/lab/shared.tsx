export const format = (v: number | null | undefined) =>
  v === null || v === undefined || !Number.isFinite(v)
    ? "—"
    : String(Number(v.toPrecision(5)));

export function Choice<T extends string>({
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
      <select value={value} onChange={(e) => onChange(e.target.value as T)}>
        {options.map(([key, name]) => (
          <option key={key} value={key}>
            {name}
          </option>
        ))}
      </select>
    </label>
  );
}

export function Slider({
  label,
  value,
  min,
  max,
  step = 1,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  onChange: (v: number) => void;
}) {
  return (
    <label>
      <span>
        {label}: <b>{value}</b>
      </span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
      />
    </label>
  );
}

/** A line per series; missing values break the line. */
export function Lines({
  series,
  cursor,
  label,
}: {
  series: { name: string; values: (number | null)[]; tone: string }[];
  cursor?: number;
  label: string;
}) {
  const all = series.flatMap((s) =>
    s.values.filter((v): v is number => v !== null && Number.isFinite(v)),
  );
  if (!all.length) return <p className="feat-note">{label}: no value yet.</p>;
  const min = Math.min(...all);
  const max = Math.max(...all);
  const n = Math.max(...series.map((s) => s.values.length));
  const x = (i: number) => 8 + (n > 1 ? (i / (n - 1)) * 624 : 0);
  const y = (v: number) =>
    max === min ? 80 : 20 + ((max - v) / (max - min)) * 120;
  const path = (values: (number | null)[]) => {
    let pen = false;
    return values
      .map((v, i) => {
        if (v === null || !Number.isFinite(v)) {
          pen = false;
          return "";
        }
        const command = pen ? "L" : "M";
        pen = true;
        // A short horizontal tick keeps an isolated point visible.
        return `${command}${x(i).toFixed(1)} ${y(v).toFixed(1)}h1`;
      })
      .join("");
  };
  return (
    <>
      <svg viewBox="0 0 640 160" role="img" aria-label={label}>
        {min < 0 && max > 0 && (
          <line className="zero" x1={0} x2={640} y1={y(0)} y2={y(0)} />
        )}
        {series.map((s) => (
          <path key={s.name} className={s.tone} d={path(s.values)} />
        ))}
        {cursor !== undefined && (
          <line
            className="cursor"
            x1={x(cursor)}
            x2={x(cursor)}
            y1={0}
            y2={160}
          />
        )}
        <text x={8} y={13}>
          max {format(max)}
        </text>
        <text x={8} y={155}>
          min {format(min)}
        </text>
      </svg>
      <p className="flab-legend">
        {series.map((s) => (
          <span key={s.name} data-tone={s.tone}>
            {s.name}
          </span>
        ))}
      </p>
    </>
  );
}
