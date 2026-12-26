"use client";
// Plays frames that the Rust prototype rendered with Ratatui's TestBackend
// (examples/terminal/tests.rs). No terminal logic is reimplemented here: a key
// press only follows a recorded transition from one frame to another.
import { useEffect, useState, type KeyboardEvent } from "react";
import "./preview.css";

type Frames = {
  width: number;
  height: number;
  styles: [string, string, boolean][];
  lines: [string, number][][];
  nodes: { rows: number[]; next: Record<string, number>; say: string }[];
  scenes: {
    id: string;
    title: string;
    hint: string;
    start: number;
    keys: string[];
  }[];
  tour: {
    start: number;
    steps: {
      title: string;
      note: string;
      presses: { key: string; node: number }[];
    }[];
  };
};

const sizes = {
  "80x24": () => import("@/data/terminal/frames-80x24.json"),
  "100x30": () => import("@/data/terminal/frames-100x30.json"),
};
type Size = keyof typeof sizes;

// Cell size in SVG units: JetBrains Mono advances 0.6 em.
const CW = 8.4;
const CH = 17;

const label = (key: string) =>
  key === "." ? "Advance time (.)" : key === "Space" ? "Space" : key;

/** Browser key names to the names used in the exported frames. */
function named(event: KeyboardEvent) {
  if (event.ctrlKey || event.metaKey || event.altKey) return undefined;
  const { key } = event;
  if (key === " ") return "Space";
  if (key === "Escape") return "Esc";
  if (key === "ArrowDown") return "j";
  if (key === "ArrowUp") return "k";
  if (key === "Enter" || key.length === 1) return key;
  return undefined;
}

function Screen({ data, node }: { data: Frames; node: number }) {
  return (
    <svg
      viewBox={`0 0 ${data.width * CW} ${data.height * CH}`}
      aria-hidden="true"
      className="tui-screen"
    >
      <rect width="100%" height="100%" fill="#100a0c" />
      {data.nodes[node].rows.map((line, y) => {
        let column = 0;
        return (
          <g key={y}>
            {data.lines[line].map(([text, style], i) => {
              const [fg, bg, bold] = data.styles[style];
              const x = column * CW;
              const cells = [...text].length;
              column += cells;
              return (
                <g key={i}>
                  {bg && bg !== "#100a0c" && (
                    <rect
                      x={x}
                      y={y * CH}
                      width={cells * CW}
                      height={CH}
                      fill={bg}
                    />
                  )}
                  {text.trim() && (
                    <text
                      x={x}
                      y={y * CH + 13}
                      // Inline, to outrank the site's rule for demo SVG text.
                      style={{ fill: fg || "#e3d8d3" }}
                      fontWeight={bold ? 700 : 400}
                      textLength={cells * CW}
                      lengthAdjust="spacingAndGlyphs"
                      xmlSpace="preserve"
                    >
                      {text}
                    </text>
                  )}
                </g>
              );
            })}
          </g>
        );
      })}
    </svg>
  );
}

export function TerminalPreview() {
  const [size, setSize] = useState<Size>("100x30");
  const [data, setData] = useState<Frames>();
  const [failed, setFailed] = useState(false);
  const [mode, setMode] = useState<"tour" | "explore">("tour");
  // Guided position: the number of recorded key presses replayed so far.
  const [at, setAt] = useState(0);
  const [sceneId, setSceneId] = useState("dashboard");
  // Exploration is a key history, so it survives a change of terminal size.
  const [history, setHistory] = useState<string[]>([]);
  const [missing, setMissing] = useState("");
  const [clock, setClock] = useState(false);

  useEffect(() => {
    if (window.matchMedia("(max-width: 700px)").matches) setSize("80x24");
  }, []);
  useEffect(() => {
    let current = true;
    setFailed(false);
    sizes[size]().then(
      (loaded) => current && setData(loaded.default as unknown as Frames),
      () => current && setFailed(true),
    );
    return () => {
      current = false;
    };
  }, [size]);
  useEffect(() => {
    if (!clock) return;
    const timer = setInterval(() => press("."), 800);
    return () => clearInterval(timer);
  });

  const presses = data?.tour.steps.flatMap((step, index) =>
    step.presses.map((press) => ({ ...press, step: index })),
  );
  const scene = data?.scenes.find((s) => s.id === sceneId);
  let node = data?.tour.start ?? 0;
  if (data && presses) {
    if (mode === "tour") node = at ? presses[at - 1].node : data.tour.start;
    else {
      node = scene!.start;
      for (const key of history) node = data.nodes[node].next[key] ?? node;
    }
  }
  const upcoming = presses?.[at];
  // The step being worked on, or the last one once everything has been replayed.
  const step = upcoming?.step ?? 16;

  function press(key: string) {
    if (!data || !scene) return;
    setMissing("");
    if (data.nodes[node].next[key] !== undefined)
      setHistory((keys) => [...keys, key]);
    else if (scene.keys.includes(key))
      setMissing(
        `${label(key)} is not recorded in this state. The native prototype accepts it.`,
      );
  }

  function goTo(target: number) {
    if (!data) return;
    setAt(
      data.tour.steps
        .slice(0, target)
        .reduce((n, s) => n + s.presses.length, 0),
    );
  }

  function choose(id: string) {
    setSceneId(id);
    setHistory([]);
    setMissing("");
    setClock(false);
  }

  function onKeyDown(event: KeyboardEvent) {
    const key = named(event);
    if (mode === "tour") {
      if (event.key === "ArrowLeft") setAt(Math.max(0, at - 1));
      else if (
        event.key === "ArrowRight" ||
        (upcoming && key === upcoming.key) ||
        key === "Enter"
      )
        setAt(Math.min(presses?.length ?? 0, at + 1));
      else return;
    } else {
      if (!key || !scene?.keys.includes(key)) return;
      press(key);
    }
    event.preventDefault();
  }

  const text =
    data?.nodes[node].rows
      .map((line) =>
        data.lines[line]
          .map(([t]) => t)
          .join("")
          .trimEnd(),
      )
      .join("\n") ?? "";

  return (
    <figure
      className="demo tui not-prose"
      aria-label="Spectra Terminal preview"
    >
      <figcaption>
        <strong>Spectra Terminal</strong>
        <span className="illustrative">
          Proposed interface · simulated data
        </span>
      </figcaption>
      <div className="body">
        <div className="controls" role="group" aria-label="Preview mode">
          <button
            type="button"
            aria-pressed={mode === "tour"}
            onClick={() => {
              setMode("tour");
              setClock(false);
            }}
          >
            Guided workflow
          </button>
          <button
            type="button"
            aria-pressed={mode === "explore"}
            onClick={() => setMode("explore")}
          >
            Explore screens
          </button>
          <label className="inline">
            Terminal size
            <select
              value={size}
              onChange={(event) => setSize(event.target.value as Size)}
            >
              <option value="80x24">80 × 24</option>
              <option value="100x30">100 × 30</option>
            </select>
          </label>
        </div>

        {mode === "tour" && data && (
          <>
            <ol className="tui-steps" aria-label="Workflow steps">
              {data.tour.steps.map((s, i) => (
                <li key={s.title}>
                  <button
                    type="button"
                    aria-current={i === step ? "step" : undefined}
                    aria-pressed={i === step}
                    aria-label={`Step ${i + 1}: ${s.title}`}
                    title={s.title}
                    onClick={() => goTo(i)}
                  >
                    {i + 1}
                  </button>
                </li>
              ))}
            </ol>
            <p className="tui-note">
              <strong>
                {step + 1}. {data.tour.steps[step].title}.
              </strong>{" "}
              {data.tour.steps[step].note}
            </p>
            <div className="controls">
              <button
                type="button"
                disabled={at === 0}
                onClick={() => setAt(at - 1)}
              >
                Back
              </button>
              <button
                type="button"
                className="tui-next"
                disabled={!upcoming}
                onClick={() => setAt(at + 1)}
              >
                {upcoming
                  ? `Press ${label(upcoming.key)}`
                  : "Workflow complete"}
              </button>
              <button type="button" onClick={() => setAt(0)}>
                Restart
              </button>
            </div>
          </>
        )}

        {mode === "explore" && data && scene && (
          <>
            <div className="controls" role="group" aria-label="Screen">
              {data.scenes.map((s) => (
                <button
                  type="button"
                  key={s.id}
                  aria-pressed={s.id === sceneId}
                  onClick={() => choose(s.id)}
                >
                  {s.title}
                </button>
              ))}
            </div>
            <p className="tui-note">{scene.hint}</p>
            <div className="controls tui-keys" role="group" aria-label="Keys">
              {scene.keys.map((key) => (
                <button type="button" key={key} onClick={() => press(key)}>
                  {label(key)}
                </button>
              ))}
              <button type="button" onClick={() => choose(sceneId)}>
                Reset screen
              </button>
              {sceneId === "execution" && (
                <button
                  type="button"
                  aria-pressed={clock}
                  onClick={() => setClock(!clock)}
                >
                  Run clock
                </button>
              )}
            </div>
          </>
        )}

        <div
          className="scroll tui-frame"
          tabIndex={0}
          role="group"
          aria-label="Terminal screen. When focused, it accepts the keys shown above; in the guided workflow the right and left arrows step forward and back."
          onKeyDown={onKeyDown}
          data-node={node}
        >
          {data ? (
            <Screen data={data} node={node} />
          ) : (
            <p className="tui-note">
              {failed
                ? "The recorded frames could not be loaded. Reload the page to try again."
                : "Loading recorded frames…"}
            </p>
          )}
        </div>
        <p className="tui-status" role="status">
          {missing || data?.nodes[node].say}
        </p>
        <details>
          <summary>Screen as text</summary>
          <pre tabIndex={0}>{text}</pre>
        </details>
      </div>
    </figure>
  );
}
