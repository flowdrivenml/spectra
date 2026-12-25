"use client";
import { useState } from "react";
import {
  authors,
  eligible,
  maintainers,
  nativeRuleAllows,
  type Author,
  type Maintainer,
} from "@/lib/governance";

export function ApprovalExplorer() {
  const [author, setAuthor] = useState<Author>("external");
  const [approvals, setApprovals] = useState<Maintainer[]>([]);
  const [pushed, setPushed] = useState(false);
  const { label, required } = authors[author];
  const done = eligible(author, approvals);
  const native = nativeRuleAllows(author, approvals);
  const reset = (next: Author) => {
    setAuthor(next);
    setApprovals([]);
    setPushed(false);
  };
  const step = (title: string, detail: string, state: string) => (
    <li data-state={state}>
      <strong>{title}</strong>
      <span>{detail}</span>
    </li>
  );
  return (
    <figure className="demo not-prose" aria-label="Proposed approval workflow">
      <figcaption>
        <strong>Who would need to approve?</strong>
        <span className="illustrative">Proposed rule, not configured</span>
      </figcaption>
      <div className="body">
        <div className="controls" role="group" aria-label="Contribution author">
          {(Object.keys(authors) as Author[]).map((key) => (
            <button
              type="button"
              key={key}
              aria-pressed={author === key}
              onClick={() => reset(key)}
            >
              {authors[key].label}
            </button>
          ))}
        </div>
        <ol className="approval-flow">
          {step("Pull request", "Opened by " + label, "done")}
          {step("Automated checks", "Must pass", "done")}
          {maintainers.map((name) =>
            required.includes(name) ? (
              <li
                key={name}
                data-state={approvals.includes(name) ? "done" : "waiting"}
              >
                <strong>{name}</strong>
                <button
                  type="button"
                  aria-pressed={approvals.includes(name)}
                  onClick={() => {
                    setPushed(false);
                    setApprovals(
                      approvals.includes(name)
                        ? approvals.filter((a) => a !== name)
                        : [...approvals, name],
                    );
                  }}
                >
                  {approvals.includes(name) ? "Approved" : "Approve"}
                </button>
              </li>
            ) : (
              <li key={name} data-state="none">
                <strong>{name}</strong>
                <span>Author, cannot self-approve</span>
              </li>
            ),
          )}
          {step(
            "Integration",
            done ? "Eligible" : "Blocked",
            done ? "done" : "waiting",
          )}
        </ol>
        <div className="controls">
          <button
            type="button"
            disabled={!approvals.length}
            onClick={() => {
              setApprovals([]);
              setPushed(true);
            }}
          >
            Push a change after approval
          </button>
        </div>
        <div aria-live="polite">
          <p data-testid="proposed">
            <strong>Proposed rule:</strong>{" "}
            {done
              ? "eligible for integration."
              : "waiting for " +
                required.filter((n) => !approvals.includes(n)).join(" and ") +
                "."}
          </p>
          <p data-testid="native">
            <strong>One required code-owner approval alone:</strong>{" "}
            {native ? "GitHub would allow the merge." : "merge blocked."}
            {native && !done && (
              <em> This is the gap an additional check would close.</em>
            )}
          </p>
          {pushed && (
            <p>
              The new commits changed the approved diff, so earlier approvals
              are dismissed and review starts again.
            </p>
          )}
        </div>
      </div>
    </figure>
  );
}
