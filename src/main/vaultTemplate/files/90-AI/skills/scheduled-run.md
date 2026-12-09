---
type: skill
tags: [skill, routine, automation, personalization]
status: active
agent: "[[Organizer]]"
trigger: "Podium starts it every morning after 06:00 (runner=orkestra) / /autopilot"
---
# scheduled-run

**Goal:** Keep both layers of the vault current with **zero manual work from the user**: the PARA/daily-documentation layer (`10-Projects` session notes, `50-Daily`, `90-AI/memory`) and the Karpathy wiki layer (`60-Raw` → `70-Wiki`).

**The vault is AI-only.** The user never fills in anything by hand. Their Claude conversations feed it:
1. **Podium notes** (main source). Podium reads the user's conversations and writes `type: session-note` notes with `source: orkestra` into `00-Inbox/` (format: `90-AI/INBOX_RULE.md`). The user works in long chats and rarely saves by hand, so these notes are the normal case.
2. **In-session notes** (optional). A project session may drop a note itself.
3. **Daily round** (this skill). It turns all of the above, plus the project scan, into project notes, wiki, daily note, memory and the user's page for Claude ([[{{FOR_CLAUDE}}]]).

**When it runs: once a day, in the morning, for the previous day.** Podium starts it at its first check after 06:00. Why: most notes come in the evening and after midnight, so a round in the evening would leave a full day of notes waiting in the Inbox.

**No approvals.** The round never asks and never leaves checkboxes for the user. Anything reversible inside the vault (moves with `mv -n`, edits to AI-written notes, `sources.txt` changes, fixing vault scripts) → just do it and note it in one line under `## {{SYSTEM_NOTES}}`. Things the safety rules forbid (deletes, writing to `40-Archive/`, editing existing `60-Raw/` files, external services, secrets) → don't do them; if relevant, mention them under `## {{SYSTEM_NOTES}}` as information, not as a question.

## Environment
- The working folder is the vault. Work in place.
- Times: always the machine's local time, `date "+%F %H:%M %A"`.
- `scan_projects.py` scans every folder under `~/Projects/` plus the lines in `90-AI/scripts/sources.txt` (it skips the vault itself). A newly discovered project shows up in `_changes.md` like any other; give it a wiki project page via [[refresh]] as usual. A source whose path is missing (an external disk not plugged in) shows "PATH NOT FOUND"; that is normal, don't report it more than once a week.
- No deletes. `mv -n` inside the vault is fine.
- Follow `CLAUDE.md` (safety, no secrets, wikilinks, {{CONTENT_LANGUAGE}} content).

## Daily round
**The day being closed** = yesterday's date. The {{PROJECT_NOTE}}s, wiki and memory take every note in the Inbox; each daily note gets only the notes whose `date:` is its own day.

Start. **Run once per day:** `python3 90-AI/scripts/round_marker.py due`. Exit 1 (not due: today's round already ran, or one is running) → report "{{ALREADY_RAN}}" and stop. Skip this check only when the user asks for a run in chat. Otherwise record the start: `python3 90-AI/scripts/round_marker.py start --runner <runner>` (`orkestra` when the prompt says runner=orkestra, otherwise `manual`).
1. **Project scan:** first read the current `60-Raw/projects/_changes.md` and keep its list (the script overwrites it and the last round may not have processed it), then run `python3 90-AI/scripts/scan_projects.py`. `latest.md`, `_changes.md`, `_state.json` are the script's own working files and may be rewritten; dated snapshots are never edited.
1b. **Claude Code memory:** first read the current `60-Raw/claude-memory/_changes.md` and keep its list (the script rewrites it), then run `python3 90-AI/scripts/collect_claude_memory.py`. It copies new or changed files from `~/.claude/projects/*/memory/` as new dated, secret-redacted files. For each listed file read its frontmatter `type`:
   - `feedback` / `user` → [[{{FOR_CLAUDE}}]] with the rules of step 4b; these are explicit signals (Claude saved them because the user said them).
   - `project` → the matching `10-Projects/<Project>/<Project> – {{PROJECT_NOTE}}.md`. Folder name `-Users-<name>-Projects-X` = path `~/Projects/X`; map it with the note's `repo:` field. Facts newer than the note win; don't repeat what the note already says.
   - `reference` → the project's wiki page.
   - Folders for the home directory or the Desktop are not one project: feedback/user → [[{{FOR_CLAUDE}}]], facts about the user → [[profile]].
2. **Session notes → project notes:** group `type: session-note` notes in `00-Inbox/` by project. For each project update `10-Projects/<Project>/<Project> – {{PROJECT_NOTE}}.md`: front matter `repo:` (the project's path) and `{{UPDATED_FIELD}}:`, sections `## {{ABOUT}}`, `## {{SO_FAR}}`, `## {{DECIDED}}`, `## {{UNFINISHED}}`, `## {{NEXT_STEP}}`, `## {{LESSONS}}`. Keep still-valid content; add only what the notes say. Several Podium notes for one project on one day (incremental saves) → merge them. A `project:` that matches no `10-Projects/` folder → it is a new project: create the folder and its {{PROJECT_NOTE}}. Podium puts the summary of these sections in front of every new session of the project, so keep the headings exactly as written.
2b. **Project activity without notes:** every project in the old or the new `_changes.md` list (step 1) counts as changed. For each changed project, work out what was done since its previous snapshot:
   - Previous date = the second-newest dated file in `60-Raw/projects/<name>/` (only one file → brand-new project: describe what the project is and its current state instead).
   - Evidence, in this order: `git -C <path> log --since="<previous date>" --format="%ad %s" --date=short` · `git -C <path> status --short | head -30` · the `Recently changed files` section of `latest.md` · a diff of the TODO/README/docs sections against the previous snapshot. Read only these parts; never copy source code.
   - Skip the project if a session note already covered the same work (compare with `{{UPDATED_FIELD}}` and the notes being processed). Ignore churn that says nothing about the work (only build/lock/asset files).
   - Otherwise update the project's {{PROJECT_NOTE}} exactly as in step 2 (create the folder and note if missing; `repo:` = project path). Mark these additions with `({{AUTO_SCAN}}, <YYYY-MM-DD>)` and write only what the evidence shows: commit messages and changed files → "{{SO_FAR}}"; open TODO items → "{{NEXT_STEP}}". Don't guess decisions or reasons that the evidence doesn't state.
   - These projects then flow through steps 3–5 like the others (episodic, wiki, daily note line under `## {{AI_SESSIONS}}` with the prefix "({{SCAN}})").
2c. **Decision log:** `python3 90-AI/scripts/decision_log.py` (any time before the notes are moved; it reads `00-Inbox/` and `60-Raw/notes/` and skips notes already logged). It copies every session note's `## {{DECISIONS}}` section word for word into `10-Projects/<Project>/<Project> – {{DECISION_LOG}}.md`; log the line it prints. Then, for each project it named, compare the new entries with the older ones in the same log: a new decision that replaces an older one → append ` {{REPLACED_BY}}: [[<new note>]] (<YYYY-MM-DD>)` to the old bullet. Never delete or reword an entry. The {{PROJECT_NOTE}}'s `## {{DECIDED}}` stays the short current summary; the full history lives in the log. Podium's Today card shows the day's decisions from these logs.
3. **Episodic:** one `90-AI/memory/episodic/YYYY-MM-DD - <Project> <short topic>.md` per project per day (5–10 bullets, link the {{PROJECT_NOTE}}). Append if it exists.
4. **Wiki layer, projects:** fold the session notes into `70-Wiki/projects/<page>` per [[refresh]] steps 4–5 (no page yet → create it per `90-AI/rules/wiki-rules.md` and add it to `index.md`).
4a. **Knowledge compile (required in every round with notes).** Project pages alone are half of the wiki: the knowledge layer grows only when lessons leave them. Read `90-AI/rules/wiki-rules.md`, then go through the `## {{LEARNED}}` and `## {{DECISIONS}}` of every processed note (and what step 2b found) and ask of each item: would this help in another project?
   - A lesson that carries over (a bug's cause, a pattern, a pitfall, a way of testing) → extend the matching `70-Wiki/concepts/<slug>.md` or create one (look in `index.md` and `ls 70-Wiki/concepts` first; extend before you create), plus one line in [[lessons]].
   - A tool, library, platform or API the user used in a new way → `70-Wiki/tech/<slug>.md`, created or extended: what it is, how they used it, its pitfalls, which projects.
   - Something the user did for the first time and can show (shipped, debugged, designed) → [[skills]] with the evidence link. A fact about the user → [[profile]].
   - New pages go into `index.md`; every page links its source note in `60-Raw/notes/` and at least one project page.
   - Log one line: `{{COMPILE}}: <n> concepts, <n> tech, <n> lessons, <n> skills`, or `{{COMPILE}}: {{NO_GENERAL_LESSON}} (<why>)`. Never leave this line out: an unexplained zero is a failed step.
4b. **Personalization ([[{{FOR_CLAUDE}}]]):** before the notes are moved, collect the `## {{SIGNALS}}` sections of the session notes being processed and update [[{{FOR_CLAUDE}}]].
   - Explicit preference or correction (the user said it) → add or update one bullet in the matching section, with the date `(YYYY-MM-DD)`.
   - Project-only signal (tagged `{{PROJECT_TAG}}` in the note, or clearly about one project only) → it belongs in that project's `<Project> – {{RULES_NOTE}}.md` under `## {{CORRECTIONS}}`, not here. Project sessions write it there themselves (their opening card from `90-AI/scripts/session_card.py` says how), so check that section first: already there → skip; missing → add it as `- <rule> — why: <one sentence> (YYYY-MM-DD)`. The same rule in the `## {{CORRECTIONS}}` of 2+ projects → it is general: add it here and keep the project lines.
   - Pattern only inferred, not said → add it only once it shows up on 2+ different days; until then keep it in that day's episodic note.
   - A new signal contradicts an old bullet → replace the old one (newer wins) and say so in one line under `## {{SYSTEM_NOTES}}`.
   - Keep the page ≤60 lines, {{CONTENT_LANGUAGE}}, in short instructions Claude can follow. At most one line per active project, no secrets.
   - Facts about the user (studies, work, availability) → [[profile]]. Cross-project technical lessons → [[lessons]]. Neither goes into [[{{FOR_CLAUDE}}]].
4c. **Open questions and lessons:**
   - `90-AI/memory/working/Open Questions.md`: one line per question, in exactly this format: `- q-<YYYYMMDD>-<slug> | <question in {{CONTENT_LANGUAGE}}> | {{Q_PROJECT}}: <Project> | {{Q_OPEN}}: <YYYY-MM-DD>`. Two kinds:
     - **Waiting facts:** a fact a project depends on (an interview result, a delivery outcome, a reply) that has been unknown or unconfirmed for 14+ days.
     - **Today's questions:** as many as the round's sessions and project changes really leave open, with no quota either way: never drop a real open point to keep the list short, never invent one to fill it. Drawn from them: a decision left open, a result not yet tried (on a device, in the installed app), the reason behind a choice the notes don't give, which way to go when the notes disagree. Each one answerable in one line and specific (name the feature, the file or the date). Never ask what the notes already answer, and never ask the same thing twice.
     No line limit; most important first (career and deadlines first); Podium shows every question on its "Today" card, grouped by project. One question per open point; points of one project that share an answer go into one question. A today's question still unanswered after 7 days: remove it without marking anything.
   - Answers arrive as `type: answer` notes in `00-Inbox/` (`question: <id>`). Apply the answer to the right notes, remove the question line, then move the answer note to `60-Raw/notes/`.
   - A waiting fact open for 30+ days: remove it, mark the fact `{{UNVERIFIED}} (<YYYY-MM-DD>)` in its note and don't ask again.
   - Each active project's {{PROJECT_NOTE}} keeps a `## {{LESSONS}}` section of at most 8 one-line rules, each with its wikilink: 3–6 from [[lessons]] and `70-Wiki/concepts/` that fit the project's current work, plus 1–3 pitfalls from the `70-Wiki/tech/` pages of the project's stack, starting with the tech's name (`- Electron: … → [[electron]]`). When a tech page gains a lesson in step 4a, check which projects use that tech. Update it when the project's work or the lessons change. Leave the section out when nothing fits. Podium puts it in front of every new session of that project.
4e. **Move** the processed notes to `60-Raw/notes/` (`mv -n`). Other Inbox notes → [[process-inbox]].
5. **Daily note:** run [[daily-brief]] for the day being closed, and for every other date that processed notes carry in `date:` (it creates or extends `50-Daily/YYYY-MM-DD.md` from `Templates/Daily Note.md`). Today's note is not created in the morning; Podium's Today card shows the newest filled note.
6. **Memory + logs:** [[Current Context]] (≤50 lines, no "waits for the user" items), [[Lessons Learned]] if the system learned something, `90-AI/logs/YYYY-MM-DD Log.md`, `70-Wiki/log.md`, [[Heartbeats]] rows.
7. **Sunday:** also run [[weekly-review]] (includes [[lint]] + [[memory-consolidate]]).
8. Report in {{CONTENT_LANGUAGE}}, ≤6 lines: what changed, what the AI decided on its own.
9. **Close:** `python3 90-AI/scripts/round_marker.py finish ok` (`finish failed` when a step broke and the round could not finish), then `sh 90-AI/scripts/vault_commit.sh "Daily round <day being closed>"`. The commit gives every round an undo point. When the script says a secret blocked the commit, find it with `git diff`, remove it from the note and run the commit again.

## Catch-up
If the last round (`last-run.json`) closed a day before yesterday, also process the missed days: daily notes for those dates get their `{{DAY_SUMMARY}}` from that day's session notes/logs (mark "({{LATE}}: <today>)").

## Rules
- Nothing happened (no notes, no memory changes, no project changes) → write one line under `## {{DAY_SUMMARY}}` of the day being closed ("{{QUIET_DAY}}"), log one line, then do step 9 and stop.
- Never write checkboxes (`- [ ]`) or "the user should do / approve" lines anywhere. Suggestions go under `## {{TOMORROW}}` as plain bullets.
- **No empty or filler sections** in any note: a section with nothing to say is left out. No "none", placeholder bullets or leftover template comments.
- **`## {{SYSTEM_NOTES}}` is for news only.** Recurring known conditions (the round ran late, an external disk is not plugged in) go to the log and [[Heartbeats]], not into the daily note, unless something changed (a new failure, a missed day).
- Large files (>300 lines): read partially.
- Never write secrets (`.env` contents, keys, tokens, passwords, connection strings).
