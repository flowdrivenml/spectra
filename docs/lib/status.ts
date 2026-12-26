// Maturity of a proposal or capability. Change wording and colors here only.
export const statuses = {
  exploratory: ["Exploratory", "lavender", "An idea under investigation."],
  proposed: ["Proposed", "amber", "A concrete design open for discussion."],
  accepted: ["Accepted", "blue", "Agreed direction, not yet built."],
  prototype: ["Prototype", "lavender", "Exploratory code without a contract."],
  development: ["In development", "teal", "Being implemented in Spectra."],
  implemented: ["Implemented", "green", "Code exists."],
  verified: ["Verified", "green", "Implemented and independently checked."],
} as const;
export type Status = keyof typeof statuses;
export const isStatus = (value: string): value is Status =>
  Object.hasOwn(statuses, value);
