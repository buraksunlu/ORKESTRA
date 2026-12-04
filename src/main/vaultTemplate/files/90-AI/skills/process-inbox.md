---
type: skill
tags: [skill, routine]
status: active
agent: "[[Organizer]]"
trigger: "/process-inbox / 5+ notes in inbox"
---
# process-inbox

**Goal:** Classify raw notes in `00-Inbox/` and route them to the right layer.

## Steps
1. List notes in `00-Inbox/`.
2. Build a plan table using CLAUDE.md → "Inbox triage":
   | Note | Type | Target | Reason |
   Types: `action` · `knowledge` (→ wiki) · `article` · `idea/reference` · `area` · `unsure`. A mixed note is split into parts first.
3. Proceed without asking (the user does not approve routine moves). More than 5 moves → still do them, then list the table under "{{SYSTEM_NOTES}}" in today's daily note.
4. Per type:
   - **action** → add it to the project's `<Project> – {{PROJECT_NOTE}}` ("{{UNFINISHED}}" / "{{NEXT_STEP}}") or to "{{TOMORROW}}" in today's daily note, as a plain bullet (no `- [ ]` checkbox). Link back to the source.
   - **knowledge** (session note, decision, lesson) → run [[ingest]] (note goes to `60-Raw/notes/`, wiki gets updated). Extract actions first.
   - **article** → `60-Raw/articles/` + [[ingest]].
   - **idea/reference** → split if not atomic; add frontmatter + ≥1 wikilink; move to `30-Resources/` (or a subfolder).
   - **area** → `20-Areas/<Area>/` (create if missing).
   - **unsure** → closest target; one line under `## {{SYSTEM_NOTES}}` saying where it went.
5. Always **preserve the user's original text**; only add structure/metadata. The processed original goes to `60-Raw/notes/YYYY-MM-DD-<kebab>.md` with `routed_to:` frontmatter.
6. Log one `source → target` line per move.
7. New classification pattern → [[Lessons Learned]].
8. Update [[Heartbeats]].

## Rules
- No deletes. Seemingly worthless note → `60-Raw/notes/` with `routed_to: none`.
- `type: session-note` notes are also handled by [[refresh]]; no conflict (a moved note is no longer in the Inbox).
