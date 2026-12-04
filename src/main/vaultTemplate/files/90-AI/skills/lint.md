---
type: skill
tags: [skill, wiki, karpathy, routine]
status: active
agent: "[[Reflector]]"
trigger: "/lint / inside weekly-review"
---
# lint

**Goal:** Health check for the vault, especially the wiki.

## Checks
1. **Broken wikilinks** — `[[...]]` with no target (ignore inline code, code blocks, `Templates/`).
2. **Orphans** — notes with no incoming links (except index).
3. **Index gaps** — `70-Wiki/` pages missing from `index.md`.
4. **Stale pages** — wiki page `updated` older than its `60-Raw/projects/<name>/latest.md` snapshot.
5. **Contradictions & open questions** — `[!warning]`, `[!question]` callouts; inconsistencies between pages.
6. **Missing pages** — frequently mentioned concepts/tech without a page; missing cross-links.
7. **System** — Inbox notes older than 7 days, empty folders, duplicate note names, [[Current Context]] over 50 lines.

Use a script instead of reading every file (saves context). Run it from the vault folder:
```bash
python3 - <<'PY'
import re, pathlib, collections
fs=[p for p in pathlib.Path('.').rglob('*.md') if not {'.obsidian','.claude'}&set(p.parts)]
c=collections.Counter(p.stem.lower() for p in fs); print("dupes:",[s for s,n in c.items() if n>1 and '60-raw' not in s])
for p in fs:
    if 'Templates' in p.parts or '60-Raw' in p.parts: continue
    t=re.sub(r'```.*?```|`[^`\n]*`','',p.read_text(errors='ignore'),flags=re.S)
    for l in re.findall(r'\[\[([^\]|#]+)',t):
        if l.strip().lower() not in c: print(f'broken {p}: [[{l}]]')
PY
```

## Output
Report findings by priority ({{CONTENT_LANGUAGE}}). Apply safe fixes (index entries, link fixes); propose content changes. Append `## [date] lint | …` to `70-Wiki/log.md` and log.
