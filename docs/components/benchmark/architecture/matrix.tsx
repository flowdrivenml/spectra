"use client";
import { useState } from "react";
import {
  benchComponents,
  benchStatuses,
  domains,
  type BenchStatus,
  type Domain,
} from "@/data/benchmark/components";
import { basePath } from "@/lib/site.mjs";

export function ComparisonMatrix() {
  const [domain, setDomain] = useState<Domain | "">("");
  const [status, setStatus] = useState<BenchStatus | "">("");
  const [query, setQuery] = useState("");
  const needle = query.trim().toLowerCase();
  const shown = benchComponents.filter(
    (c) =>
      (!domain || c.domain === domain) &&
      (!status || c.status === status) &&
      (!needle || (c.name + " " + c.note).toLowerCase().includes(needle)),
  );
  return (
    <div className="bench-matrix not-prose">
      <div className="bench-matrix-filters">
        <label>
          Domain
          <select
            value={domain}
            onChange={(e) => setDomain(e.target.value as Domain | "")}
          >
            <option value="">All domains</option>
            {Object.entries(domains).map(([key, text]) => (
              <option key={key} value={key}>
                {text}
              </option>
            ))}
          </select>
        </label>
        <label>
          Status
          <select
            value={status}
            onChange={(e) => setStatus(e.target.value as BenchStatus | "")}
          >
            <option value="">All statuses</option>
            {Object.entries(benchStatuses).map(([key, text]) => (
              <option key={key} value={key}>
                {text}
              </option>
            ))}
          </select>
        </label>
        <label>
          Search
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
        <p aria-live="polite" data-testid="matrix-count">
          {shown.length} of {benchComponents.length} dimensions
        </p>
      </div>
      <p className="bench-matrix-caveat">
        “Existing code” means code in the linked repository. None of it is part
        of Spectra, and listing a row does not mean it has been benchmarked or
        that every combination is valid.
      </p>
      {Object.entries(domains).map(([key, text]) => {
        const rows = shown.filter((c) => c.domain === key);
        if (!rows.length) return null;
        return (
          <details key={key} open={Boolean(domain || status || needle)}>
            <summary>
              <strong>{text}</strong> <span>{rows.length}</span>
            </summary>
            <ul>
              {rows.map((c) => (
                <li key={c.name}>
                  <div>
                    <strong>{c.name}</strong>
                    <span className="bench-status" data-status={c.status}>
                      {benchStatuses[c.status]}
                    </span>
                  </div>
                  <p>{c.note}</p>
                  {(c.page || c.sources) && (
                    <p className="bench-matrix-links">
                      {c.page && (
                        <a href={`${basePath}/${c.page}/`}>Related page</a>
                      )}
                      {c.sources?.map((s) => (
                        <a key={s.href} href={s.href}>
                          {s.label}
                        </a>
                      ))}
                    </p>
                  )}
                </li>
              ))}
            </ul>
          </details>
        );
      })}
    </div>
  );
}
