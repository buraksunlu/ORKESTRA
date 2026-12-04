---
type: rule
tags: [rule, wiki]
status: active
---
# Wiki Rules (70-Wiki)

Read before creating or editing any page in `70-Wiki/`. Wiki content is written in **{{CONTENT_LANGUAGE}}**.

- File names: kebab-case, ASCII only (`my-app.md`). Small focused pages; split above ~400 lines.
- Frontmatter:
  ```yaml
  ---
  type: project | tech | concept | me | output
  status: active | paused | done | archived   # project only
  tags: []
  sources: [60-Raw/projects/<name>/latest.md]
  updated: YYYY-MM-DD
  ---
  ```
- Body: `# Title`, then a 2–3 sentence **TL;DR**.
- Project page sections: {{WIKI_SECTIONS}}.
- Sourced claims end with `({{SOURCE}}: 60-Raw/...)`. Never invent; say "{{UNVERIFIED}}" when unsure.
- Contradictions: don't delete — mark with `> [!warning] {{CONTRADICTION}}`. Open questions: `> [!question]`.
- Link related pages both ways with `[[page]]`. New tech/concept mentioned → create its page.
- `index.md`: every page listed with a one-line summary; update on every change. Read it **first** when answering questions.
- `log.md`: append-only, `## [YYYY-MM-DD] <op> | <title>`.
- Bump `updated:` on every edit.

Related: [[CLAUDE]] · [[ingest]] · [[lint]]
