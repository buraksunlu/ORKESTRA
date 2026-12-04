---
type: skill
tags: [skill, wiki, karpathy]
status: active
agent: "[[Researcher]]"
trigger: "/ask <question> / any question about the vault"
---
# ask

**Goal:** Answer from the wiki with citations; file valuable answers back into the wiki.

## Steps
1. Read `70-Wiki/index.md`, open only the relevant pages. If needed, check PARA notes (`10-`…`50-`), then `60-Raw/`, and only as a last resort the project itself.
2. Answer in {{CONTENT_LANGUAGE}} with `[[wikilink]]` citations. Never make things up — say "{{NOT_IN_WIKI}}".
3. Reusable analysis/comparison → offer to save as `70-Wiki/outputs/<kebab-title>.md` (autonomous mode: save directly, following `90-AI/rules/wiki-rules.md`). If saved, update index + `70-Wiki/log.md` (`## [date] query | <title>`).
4. If the question exposed a gap: add it to open questions in `70-Wiki/overview.md` or suggest [[research]].
5. Log.
