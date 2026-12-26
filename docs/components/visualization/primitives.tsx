"use client";
// Two primitives carry every view: a canvas field of cells and an SVG plot.
// Both take their data as numbers and offer each value as text on request.
import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import {
  colour,
  css,
  scaler,
  surface,
  type Amplitude,
  type Mode,
  type Scale,
} from "@/lib/visualization-theme";

export const fmt = (v: number | null | undefined, digits = 4) =>
  v === null || v === undefined || !Number.isFinite(v)
    ? "n/a"
    : String(Number(v.toPrecision(digits)));

export function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(640);
  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    const observer = new ResizeObserver(([entry]) =>
      setWidth(Math.max(240, Math.floor(entry.contentRect.width))),
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  return [ref, width] as const;
}

export function useMode(): Mode {
  const [mode, setMode] = useState<Mode>("dark");
  useEffect(() => {
    const root = document.documentElement;
    const read = () =>
      setMode(root.classList.contains("dark") ? "dark" : "light");
    read();
    const observer = new MutationObserver(read);
    observer.observe(root, { attributes: true, attributeFilter: ["class"] });
    return () => observer.disconnect();
  }, []);
  return mode;
}

export type Cell = { column: number; row: number };

export function Field({
  grid,
  label,
  describe,
  columnLabel,
  rowLabel,
  rowTicks,
  kind = "sequential",
  scale = "sequential",
  amplitude = "sqrt",
  /** Largest magnitude, when it must not depend on the values shown. */
  top,
  alpha,
  texture,
  outline,
  height = 300,
  flip = true,
  onPick,
  picked,
}: {
  /** grid[column][row]; null is unobserved and drawn hatched. */
  grid: (number | null)[][];
  label: string;
  describe: (cell: Cell, value: number | null) => string;
  columnLabel: (column: number) => string;
  rowLabel: (row: number) => string;
  rowTicks?: number[];
  kind?: "sequential" | "diverging";
  scale?: Scale;
  amplitude?: Amplitude;
  top?: number;
  /** Second channel, 0..1, drawn as opacity. */
  alpha?: (number | null)[][];
  /** Third channel, 0..1, drawn as diagonal strokes. */
  texture?: (number | null)[][];
  outline?: Cell[];
  height?: number;
  /** Row 0 at the bottom, as for prices. */
  flip?: boolean;
  onPick?: (cell: Cell) => void;
  picked?: Cell | null;
}) {
  const [box, width] = useWidth<HTMLDivElement>();
  const canvas = useRef<HTMLCanvasElement>(null);
  const mode = useMode();
  const columns = grid.length;
  const rows = grid[0]?.length ?? 0;
  const [own, setOwn] = useState<Cell | null>(null);
  const at = picked !== undefined ? picked : own;
  const cursor =
    at && at.column < columns && at.row < rows
      ? at
      : { column: columns - 1, row: Math.floor(rows / 2) };
  const left = 46;
  const bottom = 18;
  const w = (width - left) / Math.max(1, columns);
  const h = (height - bottom) / Math.max(1, rows);
  const yOf = (row: number) => (flip ? rows - 1 - row : row) * h;

  useEffect(() => {
    const node = canvas.current;
    const ctx = node?.getContext("2d");
    if (!node || !ctx) return;
    const ratio = window.devicePixelRatio || 1;
    node.width = width * ratio;
    node.height = height * ratio;
    ctx.scale(ratio, ratio);
    const { paper, ink, quiet } = surface(mode);
    ctx.fillStyle = css(paper);
    ctx.fillRect(0, 0, width, height);
    const values = grid.flatMap((c) =>
      c.filter((v): v is number => v !== null),
    );
    const scaled = scaler(
      top === undefined ? values : [...values, top],
      amplitude,
    );
    grid.forEach((column, c) =>
      column.forEach((v, r) => {
        const x = left + c * w;
        const y = yOf(r);
        if (v === null) {
          ctx.strokeStyle = css(quiet, 0.45);
          ctx.lineWidth = 0.6;
          ctx.beginPath();
          ctx.moveTo(x, y + h);
          ctx.lineTo(x + w, y);
          ctx.stroke();
          return;
        }
        const rgb = colour(mode, scaled.map(v), kind, scale);
        ctx.fillStyle = css(rgb, alpha ? 0.15 + 0.85 * (alpha[c][r] ?? 0) : 1);
        ctx.fillRect(x, y, w + 0.5, h + 0.5);
        const rough = texture?.[c][r] ?? 0;
        if (rough > 0.33) {
          ctx.strokeStyle = css(ink, 0.55);
          ctx.lineWidth = 0.7;
          ctx.beginPath();
          ctx.moveTo(x, y);
          ctx.lineTo(x + w, y + h);
          if (rough > 0.66) {
            ctx.moveTo(x + w, y);
            ctx.lineTo(x, y + h);
          }
          ctx.stroke();
        }
      }),
    );
    const box2 = (cell: Cell, inset: number) =>
      ctx.strokeRect(
        left + cell.column * w + inset,
        yOf(cell.row) + inset,
        Math.max(1, w - 2 * inset),
        Math.max(1, h - 2 * inset),
      );
    ctx.strokeStyle = css(ink);
    ctx.lineWidth = 1;
    outline?.forEach((cell) => box2(cell, 0));
    if (columns && rows) {
      ctx.lineWidth = 2;
      box2(cursor, -1.5);
      ctx.strokeStyle = css(paper);
      ctx.lineWidth = 1;
      box2(cursor, 0);
    }
    ctx.fillStyle = css(ink, 0.8);
    ctx.font = "11px sans-serif";
    ctx.textBaseline = "middle";
    const every = Math.max(1, Math.ceil(14 / h));
    const shown =
      rowTicks ??
      Array.from({ length: rows }, (_, i) => i).filter((i) => i % every === 0);
    for (const r of shown) ctx.fillText(rowLabel(r), 2, yOf(r) + h / 2, 42);
    ctx.textBaseline = "bottom";
    const step = Math.max(1, Math.ceil((columns * 60) / (width - left)));
    for (let c = 0; c < columns; c += step)
      ctx.fillText(columnLabel(c), left + c * w, height - 3);
  });

  const select = (cell: Cell) => {
    setOwn(cell);
    onPick?.(cell);
  };
  const key = (e: KeyboardEvent) => {
    const jump = e.shiftKey ? 10 : 1;
    const up = flip ? 1 : -1;
    const move = {
      ArrowLeft: [-jump, 0],
      ArrowRight: [jump, 0],
      ArrowUp: [0, jump * up],
      ArrowDown: [0, -jump * up],
    }[e.key];
    if (!move) return;
    e.preventDefault();
    select({
      column: Math.max(0, Math.min(columns - 1, cursor.column + move[0])),
      row: Math.max(0, Math.min(rows - 1, cursor.row + move[1])),
    });
  };
  const value = grid[cursor.column]?.[cursor.row] ?? null;
  return (
    <div ref={box} className="viz-field">
      <canvas
        ref={canvas}
        style={{ width: "100%", height }}
        role="application"
        tabIndex={0}
        aria-label={`${label}. Arrow keys move the selected cell; Shift moves by ten.`}
        onKeyDown={key}
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          const column = Math.floor((e.clientX - r.left - left) / w);
          let row = Math.floor((e.clientY - r.top) / h);
          if (flip) row = rows - 1 - row;
          if (column >= 0 && column < columns && row >= 0 && row < rows)
            select({ column, row });
        }}
      />
      <p className="viz-readout" aria-live="polite">
        {columns && rows ? describe(cursor, value) : "Nothing to show yet."}
      </p>
    </div>
  );
}

export type Point = {
  x: number;
  y: number;
  text: string;
  tone?: Tone;
  size?: number;
  shape?: "dot" | "up" | "down" | "ring";
};
export type Tone = "buy" | "sell" | "absorption" | "gold" | "ink" | "quiet";
export type Line = {
  name: string;
  points: ([number, number] | null)[];
  tone: Tone;
  dashed?: boolean;
};
export type Bar = {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
  tone: Tone;
  text: string;
  opacity?: number;
  hollow?: boolean;
};

const extent = (values: number[], pad = 0): [number, number] => {
  if (!values.length) return [0, 1];
  let lo = Infinity;
  let hi = -Infinity;
  for (const v of values) {
    lo = Math.min(lo, v);
    hi = Math.max(hi, v);
  }
  if (lo === hi) return [lo - 1, hi + 1];
  const p = (hi - lo) * pad;
  return [lo - p, hi + p];
};

/** Lines, rectangles and selectable marks on two linear axes. */
export function Plot({
  label,
  x: xTitle,
  y: yTitle,
  lines = [],
  points = [],
  bars = [],
  xDomain,
  yDomain,
  height = 220,
  children,
  onPick,
  /** Names of the rows 0, 1, …, written in a margin instead of numbers. */
  rows,
  /** Hide tick numbers where the coordinates themselves carry no meaning. */
  bare,
}: {
  rows?: string[];
  bare?: boolean;
  label: string;
  x: string;
  y: string;
  lines?: Line[];
  points?: Point[];
  bars?: Bar[];
  xDomain?: [number, number];
  yDomain?: [number, number];
  height?: number;
  children?: (
    sx: (v: number) => number,
    sy: (v: number) => number,
  ) => ReactNode;
  onPick?: (index: number) => void;
}) {
  const [box, width] = useWidth<HTMLDivElement>();
  const [chosen, setChosen] = useState<number | null>(null);
  const marks = [...points, ...bars];
  const at = chosen !== null && chosen < marks.length ? chosen : null;
  const xs = [
    ...points.map((p) => p.x),
    ...bars.flatMap((b) => [b.x0, b.x1]),
    ...lines.flatMap((l) => l.points.flatMap((p) => (p ? [p[0]] : []))),
  ];
  const ys = [
    ...points.map((p) => p.y),
    ...bars.flatMap((b) => [b.y0, b.y1]),
    ...lines.flatMap((l) => l.points.flatMap((p) => (p ? [p[1]] : []))),
  ];
  const xd = xDomain ?? extent(xs, 0.03);
  const yd = yDomain ?? extent(ys, 0.08);
  const left = rows ? 108 : bare ? 8 : 44;
  const sx = (v: number) =>
    left + ((v - xd[0]) / (xd[1] - xd[0] || 1)) * (width - left - 8);
  const sy = (v: number) =>
    8 + ((yd[1] - v) / (yd[1] - yd[0] || 1)) * (height - 40);
  const pick = (i: number) => {
    setChosen(i);
    onPick?.(i);
  };
  return (
    <div ref={box} className="viz-plot">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        height={height}
        tabIndex={0}
        role="application"
        aria-label={`${label}. Horizontal: ${xTitle}. Vertical: ${yTitle}.${marks.length ? " Arrow keys step through the marks." : ""}`}
        onKeyDown={(e) => {
          const d = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
          if (!d || !marks.length) return;
          e.preventDefault();
          pick(((at ?? (d > 0 ? -1 : 0)) + d + marks.length) % marks.length);
        }}
      >
        {[0, 0.5, 1].map((f) => {
          const vx = xd[0] + f * (xd[1] - xd[0]);
          const vy = yd[0] + f * (yd[1] - yd[0]);
          return (
            <g key={f} className="viz-axis">
              <line x1={left} x2={width - 8} y1={sy(vy)} y2={sy(vy)} />
              {!rows && !bare && (
                <text x={left - 4} y={sy(vy) + 4} textAnchor="end">
                  {fmt(vy, 3)}
                </text>
              )}
              {!bare && (
                <text
                  x={sx(vx)}
                  y={height - 18}
                  textAnchor={f === 0 ? "start" : f === 1 ? "end" : "middle"}
                >
                  {fmt(vx, 3)}
                </text>
              )}
            </g>
          );
        })}
        {rows?.map((name, i) => (
          <text key={name} x={left - 6} y={sy(i) + 4} textAnchor="end">
            {name}
          </text>
        ))}
        <text className="viz-title" x={(width + left) / 2} y={height - 4}>
          {xTitle}
        </text>
        {bars.map((b, i) => (
          <rect
            key={i}
            className={`viz-${b.tone}${b.hollow ? " viz-hollow" : ""}`}
            x={Math.min(sx(b.x0), sx(b.x1))}
            y={Math.min(sy(b.y0), sy(b.y1))}
            width={Math.max(1, Math.abs(sx(b.x1) - sx(b.x0)))}
            height={Math.max(1, Math.abs(sy(b.y1) - sy(b.y0)))}
            fillOpacity={b.opacity}
            data-chosen={at === points.length + i || undefined}
            onClick={() => pick(points.length + i)}
          >
            <title>{b.text}</title>
          </rect>
        ))}
        {lines.map((line, index) => {
          let pen = false;
          const d = line.points
            .map((p) => {
              if (!p) {
                pen = false;
                return "";
              }
              const c = pen ? "L" : "M";
              pen = true;
              return `${c}${sx(p[0]).toFixed(1)} ${sy(p[1]).toFixed(1)}`;
            })
            .join("");
          return (
            <path
              key={index}
              className={`viz-line viz-${line.tone}`}
              strokeDasharray={line.dashed ? "5 4" : undefined}
              d={d}
            />
          );
        })}
        {points.map((p, i) => {
          const cx = sx(p.x);
          const cy = sy(p.y);
          const r = (p.size ?? 4) * (at === i ? 1.5 : 1);
          const common = {
            className: `viz-${p.tone ?? "gold"}${p.shape === "ring" ? " viz-hollow" : ""}`,
            "data-chosen": at === i || undefined,
            onClick: () => pick(i),
          };
          const title = <title>{p.text}</title>;
          if (p.shape === "up" || p.shape === "down") {
            const s = p.shape === "up" ? -1 : 1;
            return (
              <path
                key={i}
                {...common}
                d={`M${cx} ${cy + s * r} L${cx + r} ${cy - s * r} L${cx - r} ${cy - s * r}Z`}
              >
                {title}
              </path>
            );
          }
          return (
            <circle key={i} {...common} cx={cx} cy={cy} r={r}>
              {title}
            </circle>
          );
        })}
        {children?.(sx, sy)}
      </svg>
      <p className="viz-caption">
        Vertical: {yTitle}.
        {lines
          .filter((l) => l.name)
          .map((l) => (
            <span
              key={l.name}
              className={`viz-key viz-${l.tone}${l.dashed ? " viz-dashed" : ""}`}
            >
              {l.name}
            </span>
          ))}
      </p>
      {marks.length > 0 && (
        <p className="viz-readout" aria-live="polite">
          {at === null ? "Select a mark for its values." : marks[at].text}
        </p>
      )}
    </div>
  );
}
