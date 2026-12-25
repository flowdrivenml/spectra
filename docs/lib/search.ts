export type Section = {
  title: string;
  trail: string[];
  heading: string;
  url: string;
  body: string;
};

export function rank(index: Section[], input: string) {
  const query = input.toLowerCase().trim().replace(/\s+/g, " ");
  if (!query) return [];
  const terms = query.split(" ");
  const hits = [];
  for (const entry of index) {
    const label = (entry.heading || entry.title).toLowerCase();
    const text = entry.body.toLowerCase();
    const complete = terms.every((t) => label.includes(t));
    const context = entry.title.toLowerCase();
    if (
      !complete &&
      !terms.every((t) => text.includes(t) || context.includes(t))
    )
      continue;
    // Do not surface every child section of a matching page.
    if (!complete && !terms.some((t) => text.includes(t))) continue;
    const relevance =
      (label === query
        ? 100
        : label.includes(query)
          ? 70
          : complete
            ? 60
            : text.includes(query)
              ? 50
              : 40) +
      (entry.heading ? 0 : 2) +
      (label.startsWith(query) ? 1 : 0);
    const pos = text.indexOf(query);
    const start = pos >= 0 ? pos : text.indexOf(terms[0]);
    const from = Math.max(0, entry.body.lastIndexOf(" ", start - 28) + 1);
    const to = entry.body.indexOf(" ", start + 96);
    const snippet =
      complete || start < 0
        ? ""
        : (from > 0 ? "… " : "") +
          entry.body.slice(from, to < 0 ? undefined : to) +
          (to < 0 ? "" : " …");
    hits.push({ entry, relevance, snippet });
  }
  // Prefer distinct destinations for broad terms while keeping section links.
  const seen = new Set<string>();
  return hits
    .sort((a, b) => b.relevance - a.relevance)
    .filter(({ entry }) => {
      const page = entry.url.split("#")[0];
      if (seen.has(page)) return false;
      seen.add(page);
      return true;
    })
    .slice(0, 12);
}
