// The header switcher, the sidebars and the search all divide the site this way.
export const sections = {
  proposal: {
    label: "Design Proposal",
    short: "Proposal",
    home: "/proposal/executive-summary",
    scope: "Design Proposal",
  },
  "documentation/next": {
    label: "Documentation",
    short: "Docs",
    home: "/documentation/next",
    scope: "Documentation · Next",
  },
  "documentation/stable": {
    label: "Documentation",
    short: "Docs",
    home: "/documentation/stable",
    scope: "Documentation · Stable",
  },
  engineering: {
    label: "Engineering",
    short: "Engineering",
    home: "/engineering",
    scope: "Engineering",
  },
} as const;
export type Section = keyof typeof sections;

/** Everything outside documentation and engineering belongs to the proposal. */
export function sectionOf(url: string): Section {
  const path = url.split(/[?#]/, 1)[0].replace(/^\/|\/$/g, "") + "/";
  if (path.startsWith("documentation/stable/")) return "documentation/stable";
  // Next is the default version until a release exists.
  if (path.startsWith("documentation/")) return "documentation/next";
  if (path.startsWith("engineering/")) return "engineering";
  return "proposal";
}
