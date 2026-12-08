# Second brain inbox rule

This project feeds the user's second brain (vault: `{{VAULT}}`).

**Who writes these notes:** only AI. The user never writes them by hand. They come from the user's Claude conversations through two channels:
1. **Orkestra** (main channel) — the app the user runs their Claude Code sessions in reads the conversations and writes the notes automatically (`source: orkestra`). This file is its rules file.
2. **A Claude session in a project** — when something notable happens, it drops a note itself (`source: claude-session`).

**When:** Only when something notable happens: a todo item finished, an architecture/tech decision made, a hard bug solved, a new concept learned, the user corrected Claude or stated a preference, or they said the work is done. Skip trivial sessions (only questions, nothing done, nothing learned).

**How:** Create `{{VAULT}}/00-Inbox/YYYY-MM-DD-<project>-<short-topic>.md`. A session may append to a file with **today's** date and the same topic that is still in `00-Inbox/`; Orkestra always writes a new file. Never append to an older or already-processed note. No need to ask; a session just mentions it in one line. Write the note in **{{CONTENT_LANGUAGE}}**:

```markdown
---
type: session-note
project: <vault project name, see "Project names">
date: YYYY-MM-DD
source: orkestra | claude-session
---
## {{DONE}}
## {{DECISIONS}}
## {{LEARNED}}
## {{NEXT}}
## {{SIGNALS}}
```

**Sections:** write only the sections that have content and leave the others out entirely: no "none", no "-", no placeholders.

**`## {{DECISIONS}}`** — one bullet per decision with its reason. Start a decision the user made themselves (picking one of the options Claude offered counts) with `{{USER_TAG}}`; decisions Claude took on its own have no tag. The evening round copies this section word for word into the project's decision log (`10-Projects/<Project>/<Project> – {{DECISION_LOG}}.md`), so write each bullet so it reads on its own.

**`## {{SIGNALS}}`** — what the conversation shows about how the user wants to work with Claude. This is about them, not about the project:
- a correction ("no, not like that", "don't do this", "too long"),
- a stated preference (detail level, explanation style, language, tools, process, tone),
- something they were clearly unhappy or happy with.
One bullet each: what they want, plus their own words in quotes, kept short. A signal that only applies to this project (not to how they work in general) starts with `{{PROJECT_TAG}}`; the evening round puts those into the project's rules instead of the general page. Only what they actually said or did; never guess. Project-specific technical decisions go under "{{DECISIONS}}", not here. The evening round turns these bullets into `70-Wiki/me/{{FOR_CLAUDE}}.md`.

**Project names:** use the name of the vault project whose `{{PROJECT_NOTE}}` has a `repo:` field matching the path; otherwise use the repository folder name as is.

**Answers to open questions:** Orkestra's "Today" card shows questions from `90-AI/memory/working/Open Questions.md`. When the user answers one, Orkestra writes a separate note `00-Inbox/YYYY-MM-DD-{{ANSWER}}-<question id>.md`:

```markdown
---
type: answer
question: <question id, e.g. q-20260101-interview>
date: YYYY-MM-DD
source: orkestra
---
<the user's answer, verbatim>
```

**Rules:**
- Max ~30 lines. No code; give file paths.
- Never write `.env` contents, keys, passwords, tokens or connection strings.
- Write only into `00-Inbox/`; touch nothing else in the vault.
