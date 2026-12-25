"use client";
import { useRef, useState, type ReactNode } from "react";

export function CodePanel({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  const source = useRef<HTMLPreElement>(null);
  const [message, setMessage] = useState("Copy");
  async function copy() {
    try {
      await navigator.clipboard.writeText(source.current!.textContent!);
      setMessage("Copied");
    } catch {
      setMessage("Select text to copy");
    }
    setTimeout(() => setMessage("Copy"), 2200);
  }
  return (
    <figure className="example not-prose">
      <figcaption>
        <strong>{label}</strong>
        <span className="code-tools">
          <button type="button" aria-live="polite" onClick={copy}>
            {message}
          </button>
        </span>
      </figcaption>
      <pre ref={source} aria-label={label} tabIndex={0}>
        {children}
      </pre>
    </figure>
  );
}
