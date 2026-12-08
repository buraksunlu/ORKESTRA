# Copies the decisions section of every session note into its project's decision log,
# 10-Projects/<Project>/<Project> – {{DECISION_LOG}}.md, so no decision is lost when the project note is summarized.
# Append-only and idempotent: a note whose wikilink is already in the log is skipped.
import argparse
import re
import sys
from datetime import date
from pathlib import Path

from session_card import read_frontmatter

VAULT_DIR = Path(__file__).resolve().parent.parent.parent
DECISIONS_HEADING = "## {{DECISIONS}}"
DECISION_LOG_SUFFIX = " – {{DECISION_LOG}}.md"
PROJECT_NOTE_LINK_SUFFIX = " – {{PROJECT_NOTE}}"
DATE_PREFIX = re.compile(r"^\d{4}-\d{2}-\d{2}")

LOG_HEADER = """---
type: project-decisions
created: {today}
tags: [decisions]
status: active
---
# {project}{suffix}

> {{DECISION_LOG_INTRO}} [[{project}{note_link}]].
"""


def decisions_section(text):
    """Body of the decisions section, kept word for word (multi-line bullets included)."""
    collected = []
    inside = False
    for line in text.splitlines():
        if line.startswith("## "):
            if inside:
                break
            inside = line.strip().startswith(DECISIONS_HEADING)
            continue
        if inside:
            collected.append(line)
    return "\n".join(collected).strip()


def project_folder(vault_dir, project_name):
    """The 10-Projects folder for a note's `project:` value, matched without case; None when there is none."""
    wanted = project_name.lower()
    for folder in Path(vault_dir, "10-Projects").iterdir():
        if folder.is_dir() and folder.name.lower() == wanted:
            return folder
    return None


def note_date(note, fields):
    """Front matter `date:`, else the date the file name starts with."""
    match = DATE_PREFIX.match(fields.get("date", "")) or DATE_PREFIX.match(note.name)
    return match.group(0) if match else "undated"


def collect_entries(vault_dir, notes):
    """(project folder, date, note, decisions) for every session note that has decisions, oldest first."""
    entries = []
    for note in notes:
        text = note.read_text(encoding="utf-8")
        fields = read_frontmatter(text)
        if fields.get("type") != "session-note":
            continue
        decisions = decisions_section(text)
        folder = project_folder(vault_dir, fields.get("project", ""))
        if decisions and folder is not None:
            entries.append((folder, note_date(note, fields), note, decisions))
    entries.sort(key=lambda entry: (entry[1], entry[2].name))
    return entries


def append_entry(folder, entry_date, note, decisions, today):
    """Appends one note's decisions; returns False when the note is already in the log."""
    log_path = folder / (folder.name + DECISION_LOG_SUFFIX)
    if log_path.exists():
        log_text = log_path.read_text(encoding="utf-8")
    else:
        log_text = LOG_HEADER.format(today=today, project=folder.name, suffix=DECISION_LOG_SUFFIX[:-3], note_link=PROJECT_NOTE_LINK_SUFFIX)
    if f"[[{note.stem}]]" in log_text:
        return False
    block = f"\n## {entry_date} · [[{note.stem}]]\n{decisions}\n"
    log_path.write_text(log_text.rstrip("\n") + "\n" + block, encoding="utf-8")
    return True


def default_notes(vault_dir):
    """Unprocessed (00-Inbox) and processed (60-Raw/notes) session notes."""
    return sorted(Path(vault_dir, "00-Inbox").glob("*.md")) + sorted(Path(vault_dir, "60-Raw", "notes").glob("*.md"))


def main():
    parser = argparse.ArgumentParser(description="Copy session-note decisions into per-project decision logs.")
    parser.add_argument("notes", nargs="*", type=Path, help="session notes (default: 00-Inbox and 60-Raw/notes)")
    arguments = parser.parse_args()

    added_per_project = {}
    for folder, entry_date, note, decisions in collect_entries(VAULT_DIR, arguments.notes or default_notes(VAULT_DIR)):
        if append_entry(folder, entry_date, note, decisions, date.today().isoformat()):
            added_per_project[folder.name] = added_per_project.get(folder.name, 0) + 1

    if not added_per_project:
        print("Decisions: nothing new")
        return 0
    for project, count in sorted(added_per_project.items()):
        print(f"Decisions: {project} +{count} notes")
    return 0


if __name__ == "__main__":
    sys.exit(main())
