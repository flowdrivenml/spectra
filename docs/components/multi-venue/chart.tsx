// A small line chart shared by the multi-venue demonstrations.
const W = 900;

export const strokes = [
  { stroke: "var(--primary)", strokeDasharray: undefined },
  { stroke: "var(--gold)", strokeDasharray: undefined },
  { stroke: "var(--coral)", strokeDasharray: "6 3" },
  { stroke: "var(--color-fd-foreground)", strokeDasharray: "2 3" },
  { stroke: "var(--color-fd-muted-foreground)", strokeDasharray: "8 4" },
];

export type Series = { name: string; points: [number, number | null][] };

export function Lines({
  title,
  series,
  span,
  marks = [],
  levels = [],
  height = 150,
}: {
  title: string;
  series: Series[];
  /** Time range of the horizontal axis, in ms. */
  span: [number, number];
  /** Bar boundaries. */
  marks?: number[];
  levels?: { value: number; label: string }[];
  height?: number;
}) {
  const values = series
    .flatMap((s) => s.points.map((p) => p[1]))
    .filter((v): v is number => v !== null)
    .concat(levels.map((l) => l.value));
  const low = values.length ? Math.min(...values) : 0;
  const high = values.length ? Math.max(...values) : 1;
  const x = (t: number) =>
    46 + (846 * (t - span[0])) / Math.max(1, span[1] - span[0]);
  const y = (v: number) =>
    14 + (height - 28) * (1 - (v - low) / (high - low || 1));
  // Values are held until the next one; an undefined value breaks the line.
  const path = (points: Series["points"]) => {
    let d = "";
    let pen = false;
    for (const [t, v] of points) {
      if (v === null) pen = false;
      else {
        d += pen ? `H${x(t)}V${y(v)}` : `M${x(t)} ${y(v)}h1`;
        pen = true;
      }
    }
    return d;
  };
  const number = (v: number) =>
    Number(v.toPrecision(5)).toLocaleString("en-US");
  return (
    <>
      <svg
        viewBox={`0 0 ${W} ${height}`}
        role="img"
        aria-label={`${title}: ${marks.length} bar boundaries`}
      >
        <text x={50} y={11}>
          {title}
        </text>
        <text x={2} y={22}>
          {number(high)}
        </text>
        <text x={2} y={height - 14}>
          {number(low)}
        </text>
        {marks.map((t, i) => (
          <line
            key={i}
            x1={x(t)}
            x2={x(t)}
            y1={0}
            y2={height}
            className="boundary"
          />
        ))}
        {levels.map((l) => (
          <g key={l.label}>
            <line
              x1={46}
              x2={892}
              y1={y(l.value)}
              y2={y(l.value)}
              className="cursor"
              strokeDasharray="3 4"
            />
            <text x={890} y={y(l.value) - 3} textAnchor="end">
              {l.label}
            </text>
          </g>
        ))}
        {series.map((s, i) => (
          <path
            key={s.name}
            d={path(s.points)}
            fill="none"
            strokeWidth={1.6}
            {...strokes[i % strokes.length]}
          >
            <title>{s.name}</title>
          </path>
        ))}
      </svg>
      {series.length > 1 && (
        <p>
          {series.map((s, i) => (
            <span key={s.name} style={{ marginRight: "1rem" }}>
              <svg
                viewBox="0 0 24 8"
                aria-hidden
                style={{
                  display: "inline",
                  width: 24,
                  height: 8,
                  border: 0,
                  marginRight: 4,
                }}
              >
                <line x1={0} x2={24} y1={4} y2={4} {...strokes[i % 5]} />
              </svg>
              {s.name}
            </span>
          ))}
        </p>
      )}
    </>
  );
}
