---
description: "Autonomous round: run every routine that is due"
---
Follow `CLAUDE.md`. Read `90-AI/heartbeats/Heartbeats.md`.
1. Get today's date and weekday (`date "+%F %A"`). From each routine's frequency and last run, decide which are due.
2. Run each due skill in its **own subagent** (daily-brief/process-inbox/refresh → organizer or project-manager; lint/memory-consolidate → reflector), in order: process-inbox/refresh first, daily-brief after them, memory-consolidate last. Pass the subagent the skill path; keep only its short report.
3. If the Inbox has 5+ notes, also run process-inbox.
4. Don't ask for approval: do reversible vault-internal work yourself; skip only what the safety rules forbid and mention it under `## {{SYSTEM_NOTES}}` in today's daily note (no checkboxes).
5. Update the Heartbeats table, append a summary to the daily log, give the user a 5-line report in {{CONTENT_LANGUAGE}}.
