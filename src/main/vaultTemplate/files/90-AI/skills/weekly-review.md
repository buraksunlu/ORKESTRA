---
type: skill
tags: [skill, routine]
status: active
agent: "[[Project-Manager]] + [[Reflector]]"
trigger: "Sundays / /weekly-review"
---
# weekly-review

**Goal:** Close the week, update projects and wiki, clean up the system.

**Context economy:** Run steps 1, 2, 6 and 7 each in its own **subagent** (organizer/reflector); keep only their short reports here.

## Steps
1. [[refresh]] (subagent: organizer).
2. Inbox not empty → [[process-inbox]] (subagent: organizer).
3. Read the last 7 daily notes (`50-Daily/`) and the "Done/Result" lines of the last 7 logs (`90-AI/logs/`) — not full files.
4. Create `50-Daily/YYYY-Www Weekly Review.md` ({{CONTENT_LANGUAGE}}) with these sections: {{WEEKLY_SECTIONS}}.
   - Projects: each brief and active wiki project gets 🟢/🟡/🔴 (with evidence) + next step. The priorities are suggestions.
   - No `- [ ]` checkboxes and no "waits for the user" items: open items are plain bullets; system issues the AI can fix, it fixes during the review.
5. Update `health` in briefs (if any). Finished projects → set `status: done` on their wiki page yourself (no moves into `40-Archive/`).
6. [[lint]] (subagent: reflector); add findings to the review.
6b. [[kontrol]] (subagent: reflector), only when `python3 90-AI/scripts/kontrol_marker.py due` exits 0 (Orkestra usually ran it earlier in the week): are the projects' open items still true? Put its report under the projects part of the review.
7. [[memory-consolidate]] (subagent: reflector).
7b. Tidy [[{{FOR_CLAUDE}}]]: merge duplicate bullets, resolve contradictions (newer wins), drop inferred bullets that the week's notes contradict, keep it ≤60 lines. Mention changes in the review in one line.
8. Log + update [[Heartbeats]].
