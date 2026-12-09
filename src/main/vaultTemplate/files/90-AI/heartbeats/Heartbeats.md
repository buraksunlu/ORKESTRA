---
type: note
tags: [heartbeat, routine]
status: active
---
# Heartbeats

> Routine definitions and last-run status. `/autopilot` reads this table and runs what is due; each skill updates its own row when it finishes.

| Routine | Skill | Frequency | Due when | Last run | Status |
|---|---|---|---|---|---|
| Daily note fill | [[daily-brief]] | Daily (daily round step 5) | Today's note has no `{{DAY_SUMMARY}}` | – | – |
| Inbox processing | [[process-inbox]] | Daily | Inbox ≥ 1 note | – | – |
| Project sync | [[refresh]] | Daily scan in the daily round; full refresh weekly | 7+ days since last full run | – | – |
| Weekly review | [[weekly-review]] | Weekly (Sun) | Sunday, not run this week | – | – |
| Wiki health | [[lint]] | Weekly | Inside weekly-review | – | – |
| Memory consolidation | [[memory-consolidate]] | Weekly | Inside weekly-review | – | – |

## Automation
1. **Writers:** Podium notes from the user's conversations, and the daily round. Podium starts the round every morning after 06:00 while it is open, for the previous day (`90-AI/scripts/round_marker.py due` decides; a missed day is caught up the next time).
2. Manual fallback: open `claude` in the vault → `/autopilot` or `/scheduled-run`.
