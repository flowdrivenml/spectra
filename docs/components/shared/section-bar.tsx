"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { sectionOf, sections } from "@/lib/sections";

/** The site-wide switcher between proposal, documentation and engineering. */
export function SectionBar() {
  const current = sectionOf(usePathname() ?? "/");
  const documentation = current.startsWith("documentation/");
  return (
    <div className="section-bar">
      <nav aria-label="Site sections">
        {(["proposal", "documentation/next", "engineering"] as const).map(
          (key) => {
            const { label, short, home } = sections[key];
            const active =
              key === current ||
              (documentation && key === "documentation/next");
            return (
              <Link
                key={key}
                href={home}
                prefetch={false}
                aria-current={active ? "true" : undefined}
              >
                <span className="long">{label}</span>
                <span className="short">{short}</span>
              </Link>
            );
          },
        )}
      </nav>
      {documentation && (
        <nav aria-label="Documentation version" className="versions">
          {(["documentation/next", "documentation/stable"] as const).map(
            (key) => (
              <Link
                key={key}
                href={sections[key].home}
                prefetch={false}
                aria-current={key === current ? "true" : undefined}
              >
                {key === "documentation/next" ? "Next" : "Stable"}
              </Link>
            ),
          )}
        </nav>
      )}
    </div>
  );
}
