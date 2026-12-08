# Evidence pack for the kontrol skill: for each project, the open items its project note claims
# ("{{UNFINISHED}}", "{{NEXT_STEP}}") next to what the repo's git history shows.
# Read-only: it never writes to the vault or to project repos. Deciding whether an item is done is the agent's job.
import argparse
import subprocess
import sys
from datetime import date, timedelta
from pathlib import Path

from session_card import PROJECT_NOTE_SUFFIX, UPDATED_FIELD, read_frontmatter, repo_path_from_field, section_body

VAULT_DIR = Path(__file__).resolve().parent.parent.parent
OPEN_SECTIONS = ["## {{UNFINISHED}}", "## {{NEXT_STEP}}"]
STALE_AFTER_DAYS = 14
GIT_LOOKBACK_DAYS = 30
MAX_COMMITS = 30


def open_items(note_text):
    """Top-level bullets of the open sections; continuation lines are left out to keep the pack short."""
    items = []
    for heading in OPEN_SECTIONS:
        for line in section_body(note_text, heading).splitlines():
            if line.startswith("- "):
                items.append(line[2:].strip())
    return items


def last_update_date(fields):
    """The update field starts with YYYY-MM-DD and may carry a remark after it."""
    try:
        return date.fromisoformat(fields.get(UPDATED_FIELD, "")[:10])
    except ValueError:
        return None


def run_git(repo, arguments):
    result = subprocess.run(["git", "-C", str(repo), *arguments], capture_output=True, text=True, timeout=20)
    if result.returncode != 0:
        return None
    return result.stdout.strip()


def git_evidence(repo, today):
    """Recent commits and the uncommitted file count, or why the repo could not be read."""
    if repo is None or not repo.exists():
        return {"error": "repo not reachable (external disk unplugged or path gone)"}
    since = (today - timedelta(days=GIT_LOOKBACK_DAYS)).isoformat()
    commits = run_git(repo, ["log", f"--since={since}", "--format=%ad %h %s", "--date=short", f"-n{MAX_COMMITS}"])
    if commits is None:
        return {"error": "not a git repository"}
    status = run_git(repo, ["status", "--short"]) or ""
    return {"commits": commits.splitlines(), "uncommitted": len(status.splitlines())}


def project_report(note, today):
    text = note.read_text(encoding="utf-8")
    fields = read_frontmatter(text)
    updated = last_update_date(fields)
    items = open_items(text)
    lines = [f"## {note.parent.name}"]
    if updated is None:
        lines.append("Last update: unreadable")
    else:
        age = (today - updated).days
        warning = f" ⚠️ {STALE_AFTER_DAYS}+ days" if age >= STALE_AFTER_DAYS and items else ""
        lines.append(f"Last update: {updated.isoformat()} ({age} days ago){warning}")
    lines.append("Open items:")
    lines.extend(f"- {item}" for item in items or ["(none)"])

    evidence = git_evidence(repo_path_from_field(fields.get("repo", "")), today)
    if "error" in evidence:
        lines.append(f"Git: {evidence['error']}")
    else:
        lines.append(f"Commits of the last {GIT_LOOKBACK_DAYS} days (uncommitted files: {evidence['uncommitted']}):")
        lines.extend(f"- {commit}" for commit in evidence["commits"] or ["(no commits)"])
    return "\n".join(lines)


def project_notes(vault_dir, only_project):
    notes = sorted(Path(vault_dir, "10-Projects").glob("*/*" + PROJECT_NOTE_SUFFIX))
    if only_project:
        notes = [note for note in notes if note.parent.name.lower() == only_project.lower()]
    return notes


def main():
    parser = argparse.ArgumentParser(description="Open items of each project next to its git evidence.")
    parser.add_argument("project", nargs="?", help="one 10-Projects folder name (default: all)")
    arguments = parser.parse_args()

    notes = project_notes(VAULT_DIR, arguments.project)
    if not notes:
        print(f"No project found: {arguments.project or '(none in 10-Projects)'}")
        return 1
    today = date.today()
    print("\n\n".join(project_report(note, today) for note in notes))
    return 0


if __name__ == "__main__":
    sys.exit(main())
