---
type: skill
tags: [skill, routine, memory]
status: active
agent: "[[Reflector]]"
trigger: "weekly / working memory over 50 lines / /memory-consolidate"
---
# memory-consolidate

**Goal:** Move knowledge between memory layers: working → episodic → semantic. The system's "sleep".

## Memory model
| Layer | Location | Question |
|---|---|---|
| Working | `90-AI/memory/working/` ([[Current Context]]) | What matters now? |
| Episodic | `90-AI/memory/episodic/` + `90-AI/logs/` | What happened, when? |
| Semantic — the user | `70-Wiki/me/` ([[profile]], [[skills]], [[lessons]]) | Who is the user, what do they know/learn? |
| Semantic — Knowledge | `70-Wiki/` | What do we know about projects/the world? |
| Semantic — System | `90-AI/memory/semantic/` ([[Lessons Learned]]) | How do agents work better? |

## Steps
1. **Working → Episodic:** In [[Current Context]], find items done or untouched for 7+ days. Save important ones as `episodic/YYYY-MM-DD - <event>.md`; remove from working. Keep Current Context ≤50 lines.
2. **Episodic → Semantic:** Read recent episodic notes and logs. Patterns repeated 2+ times?
   - The user's preference/work style → [[profile]]
   - New skill evidence → [[skills]]
   - Cross-project lesson → [[lessons]] (+ a `70-Wiki/concepts/` page if warranted)
   - Agent error/process lesson → [[Lessons Learned]]
   - **Update existing entries, don't duplicate.** Wiki edits follow `90-AI/rules/wiki-rules.md`.
3. **Semantic upkeep:** Fix contradictory/outdated entries (don't delete: `~~strike~~` + date + reason).
4. **Log rollups:** For daily logs older than 30 days, propose `90-AI/logs/YYYY-MM Summary.md` (keep originals).
5. **Self-improvement:** Repeated manual procedure → propose a draft skill (`status: draft`).
6. Log what moved where. Update [[Heartbeats]].

## Rules
- Never delete memory; only move/mark. No secrets in memory.
