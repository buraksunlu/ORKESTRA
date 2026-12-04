#!/usr/bin/env python3
"""Scans the user's projects and writes a snapshot of each into 60-Raw/projects/<name>/.

Usage:
  python3 90-AI/scripts/scan_projects.py             # all projects (only changed ones are written)
  python3 90-AI/scripts/scan_projects.py my-app      # one project
  python3 90-AI/scripts/scan_projects.py --force     # write even when nothing changed
Changed projects are listed in 60-Raw/projects/_changes.md.
Besides the lines in sources.txt, every folder under AUTO_SCAN_FOLDERS is scanned as a project.
"""
import hashlib, json, os, re, subprocess, sys, datetime
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent.parent  # the vault folder
RAW = ROOT / "60-Raw" / "projects"
STATE = RAW / "_state.json"
SKIP_DIRS = {".git", "node_modules", "build", "dist", ".dart_tool", "venv", ".venv", "__pycache__",
             "Library", "Logs", "Temp", "obj", "bin", ".idea", ".vscode", ".gradle", "Pods",
             ".next", ".tools", "UserSettings", ".DS_Store", "ios", "android", "macos", "linux", "windows", "web"}
DOC_FILES = ["README.md", "CLAUDE.md", "AGENTS.md", "TODO.md", "todo.md", "RULE.md", "ARCHITECTURE.md"]
MANIFESTS = ["package.json", "pubspec.yaml", "requirements.txt", "pyproject.toml", "go.mod", "Cargo.toml",
             "docker-compose.yml", "ProjectSettings/ProjectVersion.txt", "firebase.json"]
EXT_LANG = {".py": "Python", ".dart": "Dart", ".cs": "C#", ".ts": "TypeScript", ".tsx": "TypeScript/React",
            ".js": "JavaScript", ".jsx": "JavaScript/React", ".java": "Java", ".kt": "Kotlin", ".swift": "Swift",
            ".go": "Go", ".rs": "Rust", ".sql": "SQL", ".ipynb": "Jupyter", ".html": "HTML", ".css": "CSS",
            ".c": "C", ".cpp": "C++", ".h": "C/C++", ".md": "Markdown"}
SECRET_RE = re.compile(r"(?i)(api[_-]?key|secret|password|passwd|token|private[_-]?key|connectionstring)\s*[:=]\s*\S+")
MAX_DOC_LINES = 250
# Every subfolder here is treated as a project, so new projects need no sources.txt line. When a project
# exists in two of these folders, the first folder's copy is the one scanned.
AUTO_SCAN_FOLDERS = ["~/Projects"]
RECENT_FILES_LIMIT = 25


def now():
    return datetime.datetime.now()


def resolve(p):
    return Path(os.path.expanduser(p))


def load_sources():
    out = []
    for line in (Path(__file__).resolve().parent / "sources.txt").read_text().splitlines():
        line = line.strip()
        if not line or line.startswith("#"):
            continue
        parts = [x.strip() for x in line.split("|")]
        out.append({"name": parts[0], "path": parts[1], "note": parts[2] if len(parts) > 2 else ""})
    return out


def project_folder_name(path_text):
    """Top-level folder right under a 'Projects' folder: ~/Projects/work/api -> work."""
    parts = Path(os.path.expanduser(path_text)).parts
    if "Projects" not in parts:
        return None
    index = parts.index("Projects")
    if index + 1 >= len(parts):
        return None
    return parts[index + 1]


def discover_sources(listed_sources):
    """Projects found in AUTO_SCAN_FOLDERS that sources.txt does not already cover.

    A folder counts as covered when a listed source lives in a Projects folder of the same name.
    This way the explicit sources.txt line always wins and a project is never scanned twice.
    The vault itself is skipped: scanning it would feed the vault into itself.
    """
    covered_names = {project_folder_name(source["path"]) for source in listed_sources}
    listed_names = {source["name"] for source in listed_sources}
    discovered_names = set()
    discovered = []
    for folder_text in AUTO_SCAN_FOLDERS:
        folder = resolve(folder_text)
        if not folder.is_dir():
            continue  # e.g. an external disk that is not plugged in
        for project in sorted(folder.iterdir()):
            if not project.is_dir() or project.name.startswith("."):
                continue
            if project.resolve() == ROOT:
                continue
            if project.name in covered_names or project.name in listed_names:
                continue
            if project.name in discovered_names:
                continue  # the same project also lives in an earlier folder
            discovered_names.add(project.name)
            discovered.append({"name": project.name,
                               "path": f"{folder_text}/{project.name}",
                               "note": f"found automatically ({folder_text})"})
    return discovered


def redact(text):
    return SECRET_RE.sub(lambda m: m.group(1) + "=<REDACTED>", text)


def read(f, limit=None):
    """Reads a file without failing (cloud files that are not downloaded can raise)."""
    try:
        t = f.read_text(errors="ignore")
        return t[:limit] if limit else t
    except OSError as e:
        return f"<unreadable: {e.strerror}>"


def git(path, *args):
    try:
        r = subprocess.run(["git", "-C", str(path), *args], capture_output=True, text=True, timeout=30)
        return r.stdout.strip() if r.returncode == 0 else ""
    except Exception:
        return ""


def safe_mtime(f):
    try:
        return f.stat().st_mtime
    except OSError:
        return 0


def walk(path):
    files = []
    for dp, dns, fns in os.walk(path):
        dns[:] = [d for d in dns if d not in SKIP_DIRS and not d.startswith(".")]
        for f in fns:
            if f.startswith("."):  # .env, .DS_Store etc. (Finder noise must not change the fingerprint)
                continue
            files.append(Path(dp) / f)
        if len(files) > 20000:
            break
    return files


def tree(path, depth=2):
    lines = []
    def rec(p, d, prefix):
        if d > depth:
            return
        try:
            items = sorted([i for i in p.iterdir() if i.name not in SKIP_DIRS and not i.name.startswith(".") and not i.name.endswith(".meta")],
                           key=lambda i: (i.is_file(), i.name.lower()))
        except Exception:
            return
        for i in items[:40]:
            lines.append(f"{prefix}{i.name}{'/' if i.is_dir() else ''}")
            if i.is_dir():
                rec(i, d + 1, prefix + "  ")
        if len(items) > 40:
            lines.append(f"{prefix}... (+{len(items) - 40})")
    rec(path, 1, "")
    return "\n".join(lines[:300])


def recent_files_section(project_path, files):
    """Newest files with their change time, so the evening round can see what was worked on
    since the previous snapshot even in projects without git or with uncommitted work."""
    newest_first = sorted(files, key=safe_mtime, reverse=True)[:RECENT_FILES_LIMIT]
    lines = [f"## Recently changed files (newest {RECENT_FILES_LIMIT})", "```"]
    for file in newest_first:
        changed_at = datetime.datetime.fromtimestamp(safe_mtime(file)).strftime("%Y-%m-%d %H:%M")
        lines.append(f"{changed_at}  {file.relative_to(project_path)}")
    lines += ["```", ""]
    return lines


def snapshot(src):
    p = resolve(src["path"])
    if not p.exists():
        return None, f"PATH NOT FOUND: {src['path']}"
    files = walk(p)
    langs = Counter(EXT_LANG[f.suffix] for f in files if f.suffix in EXT_LANG)
    newest = max((safe_mtime(f) for f in files), default=0)
    head = git(p, "rev-parse", "HEAD")
    fp = hashlib.sha1(f"{head}|{int(newest)}|{len(files)}".encode()).hexdigest()[:12]

    out = [f"# Snapshot: {src['name']}", "",
           f"- path: `{src['path']}`", f"- note: {src['note'] or '-'}",
           f"- date: {now().date().isoformat()}", f"- fingerprint: {fp}",
           f"- files: {len(files)}",
           f"- last changed file: {datetime.datetime.fromtimestamp(newest).strftime('%Y-%m-%d') if newest else '-'}",
           f"- languages: {', '.join(f'{k} ({v})' for k, v in langs.most_common(8)) or '-'}", ""]
    if head:
        out += ["## Git", "",
                f"- remote: {git(p, 'remote', 'get-url', 'origin') or '-'}",
                f"- branch: {git(p, 'rev-parse', '--abbrev-ref', 'HEAD')}",
                f"- first commit: {git(p, 'log', '--reverse', '--format=%ad', '--date=short').splitlines()[0] if git(p, 'log', '-1') else '-'}",
                f"- total commits: {git(p, 'rev-list', '--count', 'HEAD')}",
                f"- contributors: {', '.join(git(p, 'shortlog', '-sn', '--all', 'HEAD').splitlines()[:6])}", "",
                "### Last 30 commits", "```", git(p, "log", "-30", "--format=%ad %s", "--date=short"), "```", ""]
    out += recent_files_section(p, files)
    out += ["## File tree (depth 2)", "```", tree(p), "```", ""]
    for name in MANIFESTS:
        f = p / name
        if f.exists():
            txt = redact(read(f))[:4000]
            out += [f"## {name}", "```", txt, "```", ""]
    for f in sorted(p.glob("*.csproj")) + sorted(p.glob("src/*/*.csproj"))[:5]:
        out += [f"## {f.relative_to(p)}", "```xml", redact(read(f))[:3000], "```", ""]
    seen = set()
    for name in DOC_FILES:
        f = p / name
        if f.exists() and name.lower() not in seen:  # macOS file names ignore case
            seen.add(name.lower())
            lines = redact(read(f)).splitlines()
            more = f"\n\n... ({len(lines) - MAX_DOC_LINES} more lines)" if len(lines) > MAX_DOC_LINES else ""
            out += [f"## {name}", "", "\n".join(lines[:MAX_DOC_LINES]) + more, ""]
    docs = p / "docs"
    if docs.is_dir():
        out += ["## docs/ contents", ""] + [f"- {d.relative_to(p)}" for d in sorted(docs.rglob("*.md"))[:50]] + [""]
    return fp, "\n".join(out)


def main():
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    force = "--force" in sys.argv
    state = json.loads(STATE.read_text()) if STATE.exists() else {}
    changed, errors = [], []
    listed_sources = load_sources()
    for src in listed_sources + discover_sources(listed_sources):
        if args and src["name"] not in args:
            continue
        fp, content = snapshot(src)
        if fp is None:
            errors.append(f"- {src['name']}: {content}")
            continue
        if not force and state.get(src["name"], {}).get("fp") == fp:
            continue
        d = RAW / src["name"]
        d.mkdir(parents=True, exist_ok=True)
        today = now().date().isoformat()
        (d / "latest.md").write_text(content)  # latest.md, _state.json, _changes.md: the script's working files
        dated = d / f"{src['name']} {today}.md"
        n = 2
        while dated.exists():  # 60-Raw is add-only: a second scan on the same day opens a new file
            dated = d / f"{src['name']} {today} ({n}).md"
            n += 1
        dated.write_text(content)
        state[src["name"]] = {"fp": fp, "scanned": today}
        changed.append(src["name"])
    STATE.write_text(json.dumps(state, indent=2, ensure_ascii=False))
    report = [f"# Changes — {now():%Y-%m-%d %H:%M}", "",
              "Projects to bring up to date (update their wiki pages from these):", ""]
    report += [f"- [[{c}]] → 60-Raw/projects/{c}/latest.md" for c in changed] or ["- (no changes)"]
    if errors:
        report += ["", "## Errors", ""] + errors
    (RAW / "_changes.md").write_text("\n".join(report) + "\n")
    print("\n".join(report))


if __name__ == "__main__":
    main()
