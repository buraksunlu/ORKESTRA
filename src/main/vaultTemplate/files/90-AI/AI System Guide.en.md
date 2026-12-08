---
type: note
tags: [guide, system]
status: active
---
# AI System Guide — how do I use it?

This vault (`{{VAULT}}`) combines two systems: **PARA + autonomous agents** (action) and **Karpathy's LLM Wiki** (knowledge). Rules: [[CLAUDE]]. Set up by Orkestra.

> **There is nothing for you to fill in.** Only AI writes the vault, and its source is your Claude conversations. Orkestra reads them and writes notes; the evening round processes the notes. You only read.

```
Your Claude conversations ─► Orkestra ─► 00-Inbox ──► Evening round ──┬─► 10-50 PARA (projects, dailies)
Project scan (git) ──────────────────────────────►                  ├─► 60-Raw ──ingest──► 70-Wiki (knowledge)
                                                                      └─► 70-Wiki/me/for-claude
                                                                              │
             every new Claude session loads it (when linked) ◄────────────────┘
```

## 1. Day to day

**There is nothing you need to do.** Work with Claude Code in Orkestra as usual.

| Who | When | What it writes |
|---|---|---|
| Orkestra | the 🧠 button, when a long piece of work ends, before a compact and on quit | Session notes in `00-Inbox/` from your conversations: what was done, decisions, lessons, next step, **Signals from the user** (your corrections and preferences) |
| Evening round | every evening after 19:00 while Orkestra is open (a missed day is caught up at the next start) | Project scan, Inbox → wiki, project Session Notes, the daily note, memory, logs, [[for-claude]]; on Sundays also the weekly review |

**How Claude adapts to you:** when you say something like "no, not like that" or "explain it shorter", Orkestra writes it into the note's `## Signals from the user` section. The evening round folds it into [[for-claude]]. If you chose to link it at setup, every new Claude session reads that page.

**Orkestra's 📅 "Today" card:** every open question at the top, grouped by project (no cap: the vault asks only what is really open), then the latest day's summary and suggestions for tomorrow project by project, then its system notes and the evening round's state. Answer a question in one line; the answer is written into `00-Inbox/` as a note and the evening round applies it.

**Project summary for new sessions:** when Orkestra opens a session, it gives Claude a short summary of the project's Session Note (what the project is, unfinished work, next step, relevant lessons).

Commands you can also run yourself (`claude` in the vault folder):

| Command | What it does |
|---|---|
| `/ask <question>` | Answer from the wiki with sources; saves valuable ones to `70-Wiki/outputs/` |
| `/ingest <project>` · `/ingest https://...` | Processes a source into the wiki |
| `/research <topic>` | Web research → `60-Raw/articles` + `70-Wiki/outputs` |
| `/create-content <topic>` | Writes a draft (never publishes) |
| `/scheduled-run` · `/autopilot` | Runs the evening round by hand |

Subagents live in `.claude/agents/`: `researcher`, `content-creator`, `organizer`, `project-manager`, `reflector`.

## 2. How memory works

| Layer | Where | Contents |
|---|---|---|
| Working | [[Current Context]] | Current focus, open items |
| Episodic | `90-AI/memory/episodic/`, `90-AI/logs/` | What happened, when |
| Semantic: you | [[profile]] · [[skills]] · [[lessons]] · [[for-claude]] | Who you are, evidenced skills, lessons, how Claude should work with you |
| Semantic: knowledge | `70-Wiki/` → [[index]] | Projects, technologies, concepts, outputs |
| Semantic: system | [[Lessons Learned]] | The agents' own lessons |

## 3. Safety in short
`40-Archive/` and `60-Raw/` are never changed · no deletes · external services only when you ask in chat · passwords, keys and tokens are never written · project code is never copied into the vault.

## 4. Undo
The vault is a git repository (only on this Mac, never pushed). Every evening round and every Claude session opened in the vault ends with an automatic commit; a change holding a password, key or token is not committed.

| You want to | Command |
|---|---|
| See the history | `git log --oneline` |
| Restore a note | `git checkout <commit> -- "<note path>"` |
| Undo the last commit | `git revert --no-edit HEAD` |
