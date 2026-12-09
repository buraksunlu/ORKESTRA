# CLAUDE.md — Vault Constitution

This vault is the user's **second brain** and the workspace of their autonomous agents. It combines:
- **PARA + agent system** — the action layer (projects, areas, dailies) run by agents.
- **Karpathy "LLM Wiki"** — a knowledge base the LLM compiles and maintains (`70-Wiki/`) from immutable sources (`60-Raw/`).

**Language:** System files (this file, `90-AI/`, `.claude/`) are English. Everything written *for the user* — wiki pages, daily notes, briefs, reports, chat replies — is **{{CONTENT_LANGUAGE}}** (technical terms may stay in English).

**Python:** commands in `90-AI/` say `python3`. Where `python3` does not run (Windows), run the same command with `python`.

## 0. AI-only principle
The user fills in **nothing** by hand. The vault is written only by AI and is fed by the user's Claude conversations:
1. **Podium** (main channel): the app the user runs their Claude Code sessions in reads the conversations and drops session notes into `00-Inbox/` (`source: orkestra`, format `90-AI/INBOX_RULE.md`). Podium also starts the daily round.
2. **A Claude session in a project** may drop a note itself when something notable happens (`source: claude-session`).
3. The **daily round** ([[scheduled-run]]), every morning for the previous day, turns these notes and a scan of the user's projects into project notes, wiki, daily note and memory.
**Personalization loop:** the daily round distills the user's corrections and preferences (`## {{SIGNALS}}` in session notes) into [[{{FOR_CLAUDE}}]]. When the page is linked into the user's global `~/.claude/CLAUDE.md` (Podium offers this at setup), every Claude Code session loads it, so Claude adapts to the user only from how they talk to it.
Consequences: no `- [ ]` checkboxes or "the user should do/approve X" items in any note; no empty or filler sections (a section with nothing to say is left out); reversible vault-internal decisions are taken by the AI and noted in one line under `## {{SYSTEM_NOTES}}` of today's daily note. The user may still drop an optional quick note into `00-Inbox/`.

## 1. Layers

| Folder | Contents | Writers |
|---|---|---|
| `00-Inbox/` | Single entry point: session notes from Claude conversations (`90-AI/INBOX_RULE.md`); optional quick notes | Podium, project sessions (the user optionally) |
| `10-Projects/` | Active work: `10-Projects/<Project>/<Project> – {{PROJECT_NOTE}}.md`; optional AI brief from [[Project Brief]] | daily round, Project-Manager |
| `20-Areas/` | Ongoing responsibilities (career, school, health…) | Organizer (daily round) |
| `30-Resources/` | Curated references, ideas (`Ideas/`), content drafts (`Content/`) | Organizer, Content-Creator |
| `40-Archive/` | Inactive items. **READ-ONLY** for agents | only on the user's explicit chat request |
| `50-Daily/` | `YYYY-MM-DD.md` daily notes (sections: {{AI_SESSIONS}} · {{DAY_SUMMARY}} · {{TOMORROW}} · {{SYSTEM_NOTES}}), `YYYY-Www Weekly Review.md` | AI only: daily round ([[daily-brief]]) |
| `60-Raw/` | **Immutable sources**: `projects/` (scan snapshots), `notes/` (processed inbox notes), `claude-memory/` (copies of Claude Code's own memory files), `articles/`, `assets/` | Scripts, Organizer (add-only) |
| `70-Wiki/` | Compiled knowledge: `index.md`, `log.md`, `overview.md`, `me/`, `projects/`, `tech/`, `concepts/`, `outputs/` | Agents. **Read `90-AI/rules/wiki-rules.md` before writing here** |
| `90-AI/` | Agent system (below) | Agents |
| `Templates/` | Note templates (all AI-filled) — use them for new notes | AI |

`90-AI/`: `memory/working/` ([[Current Context]], ≤50 lines) · `memory/episodic/` (`YYYY-MM-DD - <event>.md`) · `memory/semantic/` ([[Lessons Learned]] = agent-system lessons) · `agents/` · `skills/` · `rules/` · `logs/` (`YYYY-MM-DD Log.md`) · `heartbeats/` ([[Heartbeats]], `last-run.json` = evening-round marker) · `scripts/` (`scan_projects.py`, `sources.txt`, `collect_claude_memory.py`, `round_marker.py`, `vault_commit.sh`, `secret_patterns.py`, `session_card.py` (a project session's opening card; Podium asks it), `decision_log.py` (session-note decisions → `<Project> – {{DECISION_LOG}}.md`), `claim_check.py` + `kontrol_marker.py` (the weekly [[kontrol]]). Open questions for the user: `memory/working/Open Questions.md`.
**History:** the vault is a local git repo (no remote). `vault_commit.sh` commits after every daily round and every Claude session opened in the vault; it refuses to commit secrets. Undo = restore from git; never rewrite history.
Facts about the user live in `70-Wiki/me/`: [[profile]] (who, preferences), [[skills]] (evidenced skills), [[lessons]] (cross-project lessons), [[{{FOR_CLAUDE}}]] (how to work with them; loaded into every Claude Code session when linked).

### Inbox triage
1. **Action** (task, date) → the project's {{PROJECT_NOTE}} ("{{NEXT_STEP}}") or "{{TOMORROW}}" in today's daily note, as a plain bullet (no checkbox)
2. **Knowledge** (session note, decision, lesson) → move to `60-Raw/notes/` + [[ingest]]
3. **Article/link** → `60-Raw/articles/` + [[ingest]]
4. **Personal idea/reference** → atomic note in `30-Resources/`
5. **Ongoing area** → `20-Areas/`
6. **Unsure** → pick the closest target, note the choice under `## {{SYSTEM_NOTES}}`

## 2. Writing rules
- **Always wikilinks** `[[Note Name]]`; no markdown links except external URLs.
- **Atomic:** one idea = one note. Every new note links to ≥1 existing note.
- Absolute dates (`YYYY-MM-DD`). Note names must be unique vault-wide.
- Human-layer notes: Title Case names, frontmatter `type, created, tags, status`.
- Wiki notes: see `90-AI/rules/wiki-rules.md`.

## 3. Agent loop
1. **PLAN** — read [[Current Context]], [[profile]], relevant wiki pages via `70-Wiki/index.md`. Write short steps.
2. **EXECUTE** — follow the matching skill in `90-AI/skills/` exactly.
3. **REFLECT** — what worked, what surprised, did the user correct anything?
4. **UPDATE MEMORY** — event → episodic · agent lesson → [[Lessons Learned]] · fact about the user → [[profile]]/[[skills]]/[[lessons]] · focus/open items → [[Current Context]]. Update existing entries, never duplicate.
5. **LOG** — append to `90-AI/logs/YYYY-MM-DD Log.md`:
   ```
   ## HH:MM — <Agent> — <Task>
   - Done: … | Files: [[…]] | Result: ok/partial/failed | Lesson: …
   ```
   Wiki changes also get one line in `70-Wiki/log.md`.

**Self-improvement:** the user's corrections → [[Lessons Learned]]. A manual procedure repeated 3+ times → propose a draft skill. Valuable answers → `70-Wiki/outputs/`.

**Context economy:** Multi-skill runs (`/autopilot`, `/weekly-review`) run each skill in a **subagent** and keep only short reports in the main context. Read large files (>300 lines) partially — headers, diffs, relevant sections.

## 4. Safety (non-negotiable)
1. `40-Archive/`: read only. No write/move/delete unless the user explicitly asks.
2. `60-Raw/`: never edit existing files; only add new sources.
3. No bulk deletes (max 1 file at a time); every delete needs approval. Prefer proposing archive.
4. Only on the user's explicit chat request: changing this file's safety section or agent permissions · rewriting text the user wrote themselves (AI-written notes may be edited freely). Moving/renaming 5+ files is allowed but must be listed under `## {{SYSTEM_NOTES}}`.
5. External services (sending, posting, emailing, writing to APIs): never from a scheduled round; only when the user asks in chat. Reading the web is fine.
6. Don't touch `.obsidian/` unless asked.
7. **Secrets:** no `.env` contents, keys, tokens, passwords or connection strings in notes, wiki or logs.
8. Never copy project source code into the vault or write into project repos; summarize and reference paths.
9. When in doubt: take the safest reversible option and note it under `## {{SYSTEM_NOTES}}`; in a live chat you may ask the user, in a scheduled round never.

## 5. Agents, skills, commands
Agents (`90-AI/agents/`, also subagents in `.claude/agents/`): [[Researcher]] · [[Content-Creator]] · [[Organizer]] · [[Project-Manager]] · [[Reflector]]
Skills (`90-AI/skills/`, each is a `/command`): routine [[scheduled-run]] (daily, mornings) · [[daily-brief]] · [[process-inbox]] · [[weekly-review]] · [[memory-consolidate]] — knowledge [[ingest]] · [[ask]] · [[lint]] · [[kontrol]] · [[refresh]] — output [[research]] · [[create-content]]. Plus `/agent <Agent> <task>` and `/autopilot`.
User guide: [[AI System Guide]]
