---
type: skill
tags: [skill, routine]
status: active
agent: "[[Project-Manager]]"
trigger: "daily round step 5 ([[scheduled-run]]) / /daily-brief"
---
# daily-brief

**Goal:** Fill one day's daily note completely — the user writes nothing in it. The daily round calls it in the morning for the day it closes (usually yesterday); run on its own it fills today's note.

## Steps
1. Get the date: the day the caller names, otherwise today (`date "+%F %A"`). Open `50-Daily/<that date>.md`.
   - Already filled by an earlier run → extend it: add new projects and facts, keep the lines that are still true.
   - Missing → create from [[Daily Note]] template (fill `{{date…}}` placeholders; weekday in {{CONTENT_LANGUAGE}}).
   - Exists in a short form → add the missing frontmatter keys and sections of the template; keep the existing `## {{AI_SESSIONS}}` lines.
2. Read context:
   - That day's session notes (`date:` = that day; in the Inbox or just moved to `60-Raw/notes/`), the `90-AI/logs/` files of that day and of today, `_changes.md` from the scan.
   - Each `10-Projects/*/<Project> – {{PROJECT_NOTE}}` touched that day → "{{NEXT_STEP}}".
   - [[Current Context]].
3. Fill the sections ({{CONTENT_LANGUAGE}}, short):
   - **{{AI_SESSIONS}}** — one line per project: `- [[<Project> – {{PROJECT_NOTE}}]] – <one sentence>`. Projects updated only by the daily round's scan ([[scheduled-run]] step 2b) get the prefix "({{SCAN}})".
   - **{{DAY_SUMMARY}}** — one bullet per project that moved that day, starting with the project's name and a colon (`- <Project>: …`; Podium's "Today" card groups the day by it): 2–3 sentences on what got done, the decisions and why, and what is still untested or waiting, with wikilinks. Up to 8 bullets; something not about one project gets its own bullet without a name. Quiet day → one line saying so.
   - **{{TOMORROW}}** — one plain bullet per active project, `- <Project>: <next step>`, from its "{{NEXT_STEP}}" (suggestions, not tasks to tick); up to 5.
   - **{{SYSTEM_NOTES}}** — news only: a new failure, a missed day, a decision the AI took on its own, a change to [[{{FOR_CLAUDE}}]]. Recurring known conditions go only to the log and [[Heartbeats]].
   - **Leave out every section that has no content**, `{{AI_SESSIONS}}` included. A quiet day keeps only `## {{DAY_SUMMARY}}` with one line.
   - Delete the template's HTML comment lines.
4. Log to `90-AI/logs/YYYY-MM-DD Log.md`; update the `daily-brief` row in [[Heartbeats]].

## Rules
- Keep the headings `## {{DAY_SUMMARY}}` and `## {{TOMORROW}}` exactly as written: Podium's "Today" card reads them.
- Never invent; report only what exists in the vault or the scan.
- No `- [ ]` checkboxes, no questions to the user.
