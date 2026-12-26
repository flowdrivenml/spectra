# AI-assisted development

Spectra permits substantial AI-assisted and AI-generated implementation, and
says so openly. The correctness requirements are the same as for any code.

Provenance has two independent dimensions per component:

| Field | Values |
| --- | --- |
| `origin` | `original`, `imported`, `unknown` |
| `method` | `human`, `ai-assisted`, `ai-generated`, `mixed`, `unknown` |

Imported code also names `source_repository` and `source_revision`. A code base
can be both imported and AI-generated.

- Record meaningful implementation provenance, not every interaction.
- Do not guess about the past: `unknown` is the honest value. A maintainer may
  replace it when they know.
- Never record prompts, conversations, credentials or personal data. Tool or
  model names are optional (`note`).
- AI review is supplementary. It is stored in `reviews/ai/` and never counts
  as human review.

The imported FinThesis code is recorded with `method = "unknown"`.
