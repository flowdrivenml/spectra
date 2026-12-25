"use client";
import { useState } from "react";
import type { Maintainer } from "@/lib/governance";

const steps = (author: Maintainer, reviewer: Maintainer) => [
  ["Shared start", "Both maintainers branch from the same commit on main."],
  [
    "Independent development",
    "Each works on their own branch. No approval is needed for this.",
  ],
  [
    "Independent histories",
    "The branches diverge. Experiments on one do not affect the other.",
  ],
  ["Pull request", `${author} proposes integrating a change into main.`],
  ["Cross-review", `${reviewer} reads the change and comments.`],
  ["Automated validation", "Required checks run on the proposed result."],
  ["Requested changes", `${author} pushes a revision. Review starts again.`],
  ["Agreement", `${reviewer} approves the final version.`],
  ["Integration", "The change is merged into main."],
  ["Synchronization", "Both development branches take in the new main."],
  ["Release preparation", "Both agree that a commit on main is released."],
];
const W = 900;
const lane = { top: 46, main: 130, bottom: 214 };

export function BranchFlow() {
  const [author, setAuthor] = useState<Maintainer>("Pavlo");
  const [step, setStep] = useState(0);
  const reviewer: Maintainer = author === "Pavlo" ? "Faiyaz" : "Pavlo";
  const list = steps(author, reviewer);
  const own = author === "Pavlo" ? lane.top : lane.bottom;
  const other = author === "Pavlo" ? lane.bottom : lane.top;
  const commit = (
    x: number,
    y: number,
    name: string,
    from: number,
    color: string,
  ) =>
    step >= from && (
      <g key={name}>
        <circle cx={x} cy={y} r={9} fill={color} />
        <text x={x} y={name === "merge" ? y + 26 : y - 16} textAnchor="middle">
          {name}
        </text>
      </g>
    );
  const link = (d: string, from: number, color: string, dashed?: boolean) =>
    step >= from && (
      <path
        d={d}
        fill="none"
        stroke={color}
        strokeWidth={2.5}
        strokeDasharray={dashed ? "7 5" : undefined}
      />
    );
  const badge = (x: number, y: number, text: string, from: number) =>
    step >= from && (
      <g>
        <rect
          className="flow-badge"
          x={x - 52}
          y={y - 12}
          width={104}
          height={24}
          rx={12}
        />
        <text x={x} y={y + 4} textAnchor="middle">
          {text}
        </text>
      </g>
    );
  const mine = author === "Pavlo" ? "var(--cyan)" : "var(--coral)";
  const theirs = author === "Pavlo" ? "var(--coral)" : "var(--cyan)";
  const middle = (own + lane.main) / 2;
  return (
    <figure className="demo not-prose" aria-label="Branching workflow">
      <figcaption>
        <strong>One contribution, from branch to release</strong>
        <span className="illustrative">Illustrative history</span>
      </figcaption>
      <div className="body">
        <div className="controls">
          {(["Pavlo", "Faiyaz"] as Maintainer[]).map((name) => (
            <button
              type="button"
              key={name}
              aria-pressed={author === name}
              onClick={() => setAuthor(name)}
            >
              Change by {name}
            </button>
          ))}
          <button
            type="button"
            disabled={step === 0}
            onClick={() => setStep(step - 1)}
          >
            Previous
          </button>
          <button
            type="button"
            disabled={step === list.length - 1}
            onClick={() => setStep(step + 1)}
          >
            Next
          </button>
        </div>
        <p aria-live="polite" data-testid="branch-step">
          <strong>
            {step + 1}. {list[step][0]}.
          </strong>{" "}
          {list[step][1]}
        </p>
        <div className="scroll">
          <svg
            viewBox={`0 0 ${W} 246`}
            role="img"
            aria-label={`Branch history at step ${step + 1}: ${list[step][0]}`}
          >
            <text x={0} y={lane.top + 4}>
              dev/pavlo
            </text>
            <text x={0} y={lane.main + 4}>
              main
            </text>
            <text x={0} y={lane.bottom + 4}>
              dev/faiyaz
            </text>
            {link(`M110 ${lane.main}H860`, 0, "var(--line)")}
            {link(
              `M110 ${lane.main}C150 ${lane.main} 150 ${own} 190 ${own}`,
              0,
              mine,
            )}
            {link(
              `M110 ${lane.main}C150 ${lane.main} 150 ${other} 190 ${other}`,
              0,
              theirs,
            )}
            {link(`M190 ${own}H340`, 2, mine)}
            {link(`M190 ${other}H380`, 2, theirs)}
            {link(
              `M340 ${own}C470 ${own} 540 ${own} 600 ${lane.main}`,
              3,
              mine,
              step < 8,
            )}
            {link(
              `M600 ${lane.main}C640 ${lane.main} 640 ${own} 690 ${own}`,
              9,
              "var(--lavender)",
            )}
            {link(
              `M600 ${lane.main}C640 ${lane.main} 640 ${other} 690 ${other}`,
              9,
              "var(--lavender)",
            )}
            {link(`M380 ${other}H690`, 9, theirs)}
            {commit(110, lane.main, "base", 0, "var(--lavender)")}
            {commit(230, own, "a1", 1, mine)}
            {commit(260, other, "b1", 1, theirs)}
            {commit(340, own, "a2", 2, mine)}
            {commit(380, other, "b2", 2, theirs)}
            {badge(
              420,
              middle,
              step >= 7 ? "approved" : step >= 5 ? "checks" : "review",
              4,
            )}
            {commit(455, own, "a3", 6, mine)}
            {commit(600, lane.main, "merge", 8, "var(--lavender)")}
            {commit(690, own, "sync", 9, mine)}
            {commit(690, other, "sync", 9, theirs)}
            {step >= 10 && (
              <g>
                <circle cx={800} cy={lane.main} r={11} fill="var(--gold)" />
                <text x={800} y={lane.main - 18} textAnchor="middle">
                  release tag
                </text>
              </g>
            )}
          </svg>
        </div>
        <ol className="step-list">
          {list.map(([title], i) => (
            <li key={title}>
              <button
                type="button"
                aria-pressed={i === step}
                onClick={() => setStep(i)}
              >
                {i + 1}. {title}
              </button>
            </li>
          ))}
        </ol>
      </div>
    </figure>
  );
}
