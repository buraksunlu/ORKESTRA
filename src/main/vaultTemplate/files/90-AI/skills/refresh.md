---
type: skill
tags: [skill, wiki, karpathy, routine]
status: active
agent: "[[Organizer]]"
trigger: "/refresh / weekly"
---
# refresh

**Goal:** Bring code-project changes and project session notes into the wiki. Read `90-AI/rules/wiki-rules.md` first.

## Steps
1. Read the current `60-Raw/projects/_changes.md` first (the script overwrites it), then run `python3 90-AI/scripts/scan_projects.py` (writes only changed projects) and read it again. Pending = union of both lists + any wiki project page whose `updated` is older than its latest snapshot.
2. Find `type: session-note` notes in `00-Inbox/` (rule: `90-AI/INBOX_RULE.md`).
3. Nothing changed and no notes → say so and stop.
4. For each changed project: **don't read the whole `latest.md` if it is large** — compare its recent commits, TODO/status and stack sections with the wiki project page; update the page.
5. Fold each session note into its project page (sections from `90-AI/rules/wiki-rules.md`). Generalizable lessons → `70-Wiki/concepts/` and [[lessons]]; new skills → [[skills]]; new concept/tech → open its page; `## {{SIGNALS}}` → [[{{FOR_CLAUDE}}]] (rules: [[scheduled-run]] step 4b).
6. Move processed notes to `60-Raw/notes/`.
7. Fold "{{NEXT}}" items into the project's `<Project> – {{PROJECT_NOTE}}` "{{NEXT_STEP}}" (plain bullets, no checkboxes).
8. Update index + `70-Wiki/log.md` + daily log; mark [[Heartbeats]]. Give a short "what changed" summary in {{CONTENT_LANGUAGE}}.
9. Several changed projects → process each in its own subagent and merge the reports.
