# Spectra documentation site

The design proposal published at <https://flowdrivenml.github.io/spectra/>. Next.js, Fumadocs and MDX, exported as static files.

## Run locally

Needs Node 22 or newer. Run from `docs/`. The dev server is interactive, so it is not piped.

```sh
npm ci
npm run dev
```

Open <http://localhost:3000/spectra/>.

## Build and verify

```sh
npm run verify
```

This runs the type check, the production build, the link and anchor check and the browser tests. The first time, install the test browser with `npx playwright install chromium`. To preview the exported site, run `npm run build` and then `npm run serve`.

## Layout

| Path                          | Content                                    |
| ----------------------------- | ------------------------------------------ |
| `content/`                    | Pages (Markdown and MDX)                   |
| `navigation.json`             | Sidebar order                              |
| `data/graphs.ts`              | Graph definitions, separate from rendering |
| `components/`, `lib/`, `app/` | Rendering and interactive demonstrations   |
| `templates/`                  | Copyable page templates                    |

## Add or edit a page

Edit any file in `content/` with Neovim. No React changes are needed.

A new page needs frontmatter and one `#` title:

```md
---
status: proposed
description: One sentence, required.
nav: Optional shorter sidebar label
---

# Page title
```

Then add its path without the extension to `navigation.json`. The build fails if a page is missing from navigation, if a navigation entry has no page, or if a relative link is broken. Link to other pages by file, for example `[VPIN](../toxicity/vpin.mdx)`.

`status` is one of `exploratory`, `proposed`, `accepted`, `development`, `implemented` or `verified`. Use `accepted` only for a decision that maintainers actually agreed, and `implemented` or `verified` only for code that exists.

## Mathematics

Use `$…$` inline and `$$…$$` on separate lines. Define symbols before use and follow the notation on the feature overview page. A definition block is:

```mdx
<Definition title="Name">

Text with $math$.

</Definition>
```

For a feature specification copy `templates/feature-specification.mdx`.

## Diagrams and demonstrations

- Simple diagrams: a fenced `mermaid` block with a title after the language.
- Interactive graphs: add a `GraphSpec` to `data/graphs.ts`, then write `<Diagram name="yourName" />`.
- A new demonstration: put pure logic in `lib/`, the component in `components/interactive/`, register it in `components/mdx.tsx`, and add a test. Label invented data as illustrative and invented time as simulated.

Other components: `<Callout type="info" title="…">`, `<Status value="proposed" />`, `<StatusLegend />`, `<LogoGallery />`.

## Add a sampling rule

Operators live in `lib/sampling/operators/`, are listed in `lib/sampling/registry.ts` and each needs a hand-checked example. The steps and a complete worked extension are on the [custom rules page](content/features/sampling/custom-rules.mdx). `npx playwright test -c playwright.unit.config.ts` runs the logic tests without a build.

## Record a decision

Append an entry to `content/decisions/index.mdx` using `templates/decision.md`, with the next free number. Identifiers are never reused. The table at the top of the page is generated. `status` is `open`, `leaning`, `accepted` or `rejected`.

## Visual identity

Colours and type come from logo concept 01. Palette tokens are in `app/global.css`, the art direction in `app/theme.css`. The home page emblem is derived from the concept GIF by `scripts/emblem.py`, which only needs running again if the artwork changes.

## Publishing

`.github/workflows/docs.yml` runs nightly at 02:17 UTC on `main`: it verifies the site and deploys it to GitHub Pages. Pushes and pull requests do not start it, so run `npm run verify` locally before pushing. To publish immediately, start the workflow by hand from the Actions tab or with `gh workflow run docs.yml`. GitHub suspends scheduled workflows in a public repository after 60 days without activity.
