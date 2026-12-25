// The proposed approval matrix, as data. Nothing here is enforced anywhere.

export type Maintainer = "Pavlo" | "Faiyaz";
export const maintainers: Maintainer[] = ["Pavlo", "Faiyaz"];

export type Author = "pavlo" | "faiyaz" | "external" | "agent" | "bot";

export const authors: Record<
  Author,
  { label: string; required: Maintainer[] }
> = {
  pavlo: { label: "Pavlo", required: ["Faiyaz"] },
  faiyaz: { label: "Faiyaz", required: ["Pavlo"] },
  external: { label: "External contributor", required: maintainers },
  agent: { label: "Automated agent", required: maintainers },
  bot: { label: "Dependency update bot", required: maintainers },
};

/** Does the change satisfy the proposed matrix? */
export function eligible(author: Author, approvals: Maintainer[]) {
  return authors[author].required.every((name) => approvals.includes(name));
}

/**
 * What one required code-owner approval allows by itself, with both
 * maintainers listed as owners. Authors cannot approve their own pull request.
 */
export function nativeRuleAllows(author: Author, approvals: Maintainer[]) {
  return approvals.some((name) => name !== authors[author].label);
}
